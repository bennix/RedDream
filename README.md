# 红楼梦原生桌面版

这个目录是独立的 Electron 项目。窗口、页面、会话、图谱、原文和绘图接口都在应用进程里运行，不启动 Python，也不另开网页服务器。

人物图片、章回背景、原文、数据库和知识库文本都在本目录内。界面脚本也放在本地，不依赖外网 CDN。

原先写在本机数据库里的 API Key 不会放进安装包，也不会提交到仓库。打开应用后，在设置里填写 ZenMux API Key。

## 下载

四个安装包发布在 [v1.0.0](https://github.com/bennix/RedDream/releases/tag/v1.0.0)。下载页：<https://bennix.github.io/RedDream/>。

- macOS（Apple 芯片）DMG
- Windows 安装程序
- Linux DEB
- Linux RPM

## 启动

双击 `启动红楼梦.command`，或在该目录执行：

```bash
npm install
npm start
```

## 目录

- `electron/`：桌面窗口
- `native/`：原来 Flask 接口的原生实现
- `app/templates`、`app/static`、`app/data`：界面与人物、事件资料
- `instance/`：会话数据库、一百二十回原文、知识库

## Notice for users in the European Union (EU)

The maintainer offers this community release free of charge for education, research and personal experimentation. This describes the maintainer’s non-commercial distribution. Your rights to use, modify and redistribute the software are governed by the applicable licenses.

Back up important files before running experimental workflows. Use copies of your data and review any permissions you grant. Where a feature runs commands, automates a browser or modifies a system, test it in an isolated environment first. Verify AI-generated output before acting on it. If you enable an external service, review which files, prompts or other data it receives.

The software and any pre-built binaries are provided “as is” to the extent permitted by applicable law. Your mandatory rights under EU law remain unaffected.
