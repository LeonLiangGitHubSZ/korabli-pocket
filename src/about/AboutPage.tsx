// 关于：版本、数据更新时间、检查更新、数据来源
import { useState } from "react";
import { loadMeta, useAsync, type ShipStore } from "../data/load";
import { checkForUpdate } from "../pwa";
import { Scene } from "../components/Scene";

const fmtTime = (iso?: string) => (iso ? new Date(iso).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }) : "—");

export function AboutPage({ store, lock, onLock }: { store: ShipStore; lock: boolean; onLock: (on: boolean) => void }) {
  const meta = useAsync(loadMeta).value;
  const [check, setCheck] = useState("");
  return (
    <>
      <Scene variant="lighthouse" title="关于" tag="ABOUT · KORABLI POCKET" sub="版本、数据更新和数据来源" />
      <section className="card">
        <h2>Korabli Pocket</h2>
        <div className="kv">
          <div className="kv-row"><span className="l">舰船数据</span><span>俄服 {store.data.version.replace("Live ", "")} · {store.data.count} 艘</span></div>
          <div className="kv-row"><span className="l">数据更新</span><span>{fmtTime(meta?.shipsUpdated)}</span></div>
          <div className="kv-row"><span className="l">PR 期望值</span><span>{fmtTime(meta?.prUpdated)}</span></div>
          <div className="kv-row"><span className="l">网页版本</span><span>{__APP_VERSION__}</span></div>
        </div>
        <div className="tools">
          <button className="btn lg" onClick={async () => {
            setCheck("检查中…");
            const r = await checkForUpdate();
            setCheck(r === "update" ? "发现新版本，正在下载，稍后页面顶部会提示更新" : r === "latest" ? "已是最新版本" : "当前环境不支持离线缓存（用浏览器直接打开时正常）");
          }}>检查更新</button>
          {check && <span className="muted">{check}</span>}
        </div>
        <p className="muted">游戏每次更新后，舰船数据会在一天内自动更新。添加到主屏幕后像 App 一样使用，没网时对比功能照常可用。</p>
      </section>

      <section className="card">
        <h2>显示</h2>
        <label className="set-row">
          <span className="switch"><input type="checkbox" checked={lock} onChange={(e) => onLock(e.target.checked)} /><span /></span>
          <span>
            <b>锁定竖屏</b>
            <span className="muted">手机横过来时页面保持竖屏的样子，不跟着转。</span>
          </span>
        </label>
        <p className="muted">iPhone 不允许网页应用调用系统的方向锁定，这里是把页面反向转回来。想让所有 App 都不转，可以从右上角下拉打开控制中心，点“竖排方向锁定”。</p>
      </section>

      <section className="card">
        <h2>数据来源</h2>
        <ol className="steps muted">
          <li>舰船参数：俄服客户端的游戏参数（GameParams）和船体伤害判定盒（算核心区位置），社区仓库 DDFantasyV/MK_RU_Data 每个版本拆包；数值按游戏代码里的公式换算成港口显示值。</li>
          <li>中文名称：DDFantasyV/Korabli_localization_chs（Apache-2.0）。</li>
          <li>装甲材质名表、港口数值换算公式、散布算法、模型尺寸换算：landaire/wows-toolkit（MIT）。</li>
          <li>弹道模型（落弹时间、穿甲弹穿深）：jcw780/wows_shell（MIT）。</li>
          <li>主炮 / 副炮前后齐射角、鱼雷前后最小射界、主炮落角：浩舰（iwarship.net）。游戏参数里没有炮塔、发射管朝向，算不出来，直接用浩舰的值。</li>
          <li>俄文船名、战绩：俄服官网接口 vortex.korabli.su。</li>
          <li>详情页的船图：俄服官网舰船列表里的大图（glossary.korabli.su）；金币船 / 特殊船的插画来自俄服官方商店（armory.korabli.su），造船厂船等的插画来自官网新闻（korabli.su）。都直接从官方图片服务器加载，图片版权归 Lesta Games。</li>
          <li>PR 期望值：wows-numbers（国际服数据，俄服独有的船没有）。</li>
          <li>单船榜：yuyuko（只含它收录的账号，不是全服）。</li>
        </ol>
        <p className="muted">本工具与 Lesta Games 无关，数值以游戏内为准。</p>
      </section>
    </>
  );
}
