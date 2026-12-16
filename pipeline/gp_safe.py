"""安全读取 GameParams（游戏参数文件）。

文件格式：整个文件倒序后 zlib 解压，得到 Python pickle。pickle 能执行任意代码，而这份文件来自
第三方仓库，所以这里只放行少数内置容器类型，游戏里的类一律换成空壳（只保存属性），其他全部拒绝。
"""
from __future__ import annotations

import io
import pickle
import zlib


class Stub:
    """游戏类的空壳：只接收属性，不运行任何逻辑。"""

    def __init__(self, *args, **kwargs):
        pass

    def __setstate__(self, state):
        if isinstance(state, tuple) and len(state) == 2:
            data, slots = state
            if data:
                self.__dict__.update(data)
            if slots:
                self.__dict__.update(slots)
        elif isinstance(state, dict):
            self.__dict__.update(state)
        else:
            self.__dict__["_state"] = state


_stubs: dict[tuple[str, str], type] = {}


def _stub(module: str, name: str) -> type:
    key = (module, name)
    if key not in _stubs:
        _stubs[key] = type(name, (Stub,), {"_gp_module": module})
    return _stubs[key]


def _reconstructor(cls, base, state):
    return Stub.__new__(cls) if isinstance(cls, type) and issubclass(cls, Stub) else Stub()


_SAFE_BUILTINS = {"object": object, "set": set, "frozenset": frozenset, "bytearray": bytearray,
                  "list": list, "dict": dict, "tuple": tuple}


class SafeUnpickler(pickle.Unpickler):
    def find_class(self, module, name):
        if (module, name) in (("copyreg", "_reconstructor"), ("copy_reg", "_reconstructor")):
            return _reconstructor
        if module in ("builtins", "__builtin__"):
            if name in _SAFE_BUILTINS:
                return _SAFE_BUILTINS[name]
            raise pickle.UnpicklingError("blocked builtin %s" % name)
        if module.startswith("GameParams"):
            return _stub(module, name)
        raise pickle.UnpicklingError("blocked global %s.%s" % (module, name))


def load(path: str) -> dict:
    with open(path, "rb") as fh:
        raw = fh.read()
    plain = zlib.decompress(raw[::-1])
    obj = SafeUnpickler(io.BytesIO(plain), encoding="latin1", errors="replace").load()
    data = obj[0] if isinstance(obj, (tuple, list)) else obj
    if hasattr(data, "__dict__"):
        data = data.__dict__
    return data


def todict(o, depth: int = 0, maxdepth: int = 50):
    """把空壳对象递归转成普通 dict / list（dict 的键一律转成字符串）。"""
    if depth > maxdepth:
        return "<deep>"
    if isinstance(o, Stub):
        o = o.__dict__
    if isinstance(o, dict):
        return {str(k): todict(v, depth + 1) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [todict(v, depth + 1) for v in o]
    if isinstance(o, (set, frozenset)):
        return sorted([todict(v, depth + 1) for v in o], key=repr)
    if isinstance(o, (bytes, bytearray)):
        return o.decode("latin1")
    return o
