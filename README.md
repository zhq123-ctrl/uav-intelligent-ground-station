# 无人机智能地面站软件

本仓库归档现有软件工程、后续修改备份及开发路线图。现有功能包括点云显示、模型管理、航点编辑、航线规划与导出、裂缝检测及报告界面。

## 代码来源和版本

| 目录 | 来源 | 使用说明 |
|---|---|---|
| `baseline/` | 桌面 potree 工程；Android 配置为 rc2-touchfix16 / versionCode 18 | 旧版完整工程框架，未验证可重建最新安装包 |
| `snapshots/operations7-web/` | rc2-operations7.apk 内 assets/www | 最新安装包内可直接读取的网页资源，包含编译资源；不是全部开发源码 |
| `snapshots/source-backups/` | 报告修复、界面整合、航线导出备份 | 各次修改前的源码快照，不可直接混合覆盖为最新版 |
| `maintenance/` | 当前工作目录内修改脚本和测试 | 保留历史修改过程；硬编码旧路径，使用前必须审阅并调整 |
| `docs/` | 本次整理 | 路线图、接口草案、来源清单 |

**当前缺口：尚未找到与 operations7 完全匹配的 Android 原生开发源码、CrackDetector.java 及整套最新版构建配置。** 因此本仓库是可追溯的工程归档，不能声称能够完整重建 operations7。首个开发任务是补齐并冻结这一版本。模型权重、点云数据和安装包未入库。

## 运行和构建

旧版 Web 工程：进入 `baseline`，按原有 `package-lock.json` 安装依赖后运行 `npm run build`。原脚本 `npm start` 启动开发监视服务。依赖版本沿用工程原配置，本次未升级和验证构建。

Android：使用 Android Studio 打开 `baseline/android-rc2`，配置本机 SDK 路径；不要提交 `local.properties`。该基线不包含本次排除的 assets，需要依据原 README 恢复资源后再构建。请先完成源码补齐任务，再建立统一的资源同步与发布脚本。

查看最新网页快照时，可在 `snapshots/operations7-web` 启动静态 HTTP 服务并打开 `examples/viewer.html`。本地检测需要对应原生服务和模型，单独静态页面不能替代完整 Android 运行环境。

## 后续路线

优先打通扫描成果接收、位置校准、航线下发、执行和回传闭环；随后完善飞手、管理员、领导三类系统，云端数据与算法更新接口。详见 `docs/开发计划.md` 和配套 Excel 表。所有建议周次从正式启动计，不是承诺交付日期。

## 第三方声明

工程使用 Potree 及其依赖。保留 `baseline/LICENSE` 和依赖中的许可文件；原算法与模型的来源、授权和署名沿用其实际提供方。本仓库未授予新增的统一开源许可。默认应以私有仓库管理，公开发布前确认算法、模型与依赖授权。
