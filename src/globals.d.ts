// 构建时注入（vite.config.ts）
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** 固定查询的俄服账号 ID（GitHub 仓库变量 KP_ACCOUNT_ID，构建时注入）；没设置时在战绩页输入昵称 */
  readonly VITE_KP_ACCOUNT_ID?: string;
}
