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

[MITNC-1.0](LICENSE) · [Independent work by bennix only / 仅限 bennix 可独立授权的原创内容](LICENSING.md)

## Official distribution territory and assumption of risk

**Worldwide distribution excluding the European Economic Area (EEA).** The maintainer offers this non-commercial community release outside the EEA. The maintainer distributes this release free of charge, does not display advertisements in it, and does not collect or monetize users’ personal data in connection with its distribution. The EEA comprises the Member States of the European Union, Iceland, Liechtenstein and Norway. The maintainer does not offer official installers, system images, pre-built binaries, binary updates or support to persons located in the EEA. If you are located in the EEA, please do not download these materials from the maintainer’s official distribution channels.

**Source code and future releases.** The license accompanying each version governs that version. For any future version expressly released under separate terms excluding the EEA, persons located in the EEA must not download, clone or compile the covered source code to the extent provided by those terms and permitted by applicable law. This notice preserves rights already granted, including rights under applicable open-source and third-party licenses.

**Disclaimer and user responsibility.** To the fullest extent permitted by applicable law, the software and associated materials are provided “as is,” without warranty of any kind. Users assume the risks of their own acquisition, compilation, installation and use, and are responsible for complying with laws applicable to their conduct. Back up important data, isolate experimental workflows and verify automated output. To the fullest extent permitted by law, the maintainer disclaims liability for loss of data, damage to systems or other loss arising from such use. Mandatory statutory rights and liability that cannot lawfully be excluded remain unaffected.
