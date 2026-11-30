## 中文安装说明

> [!TIP]
> 展开页面底部的 **Assets**。macOS 下载 `.dmg`，Windows 下载 `.exe`，Linux 下载 `.AppImage` 或 `.deb`。安装前，核对下载文件的 SHA-256 与本页 `SHA256SUMS.txt` 中同名文件的值。

**macOS（Apple Silicon 和 Intel）**  
打开 `.dmg`，把 `CleanCode.app` 拖入“应用程序”，然后双击打开。如果 macOS 因无法验证开发者而阻止首次打开，请确认安装包来自本页且校验值一致，再打开“终端”，运行下面两行。第一行仅移除 CleanCode 的下载隔离标记，第二行启动应用。

```bash
xattr -dr com.apple.quarantine /Applications/CleanCode.app
open /Applications/CleanCode.app
```

**Windows** 安装程序未签名，SmartScreen 可能显示“未知发布者”。

## English installation instructions

> [!TIP]
> Expand **Assets** at the bottom of this page. Download the `.dmg` for macOS, the `.exe` for Windows, or the `.AppImage` or `.deb` for Linux. Before installing, compare the download’s SHA-256 hash with the entry for the same filename in `SHA256SUMS.txt`.

**macOS (Apple Silicon and Intel)**  
Open the `.dmg`, drag `CleanCode.app` into **Applications**, then double-click it. If macOS blocks the first launch because it cannot verify the developer, confirm that you downloaded the installer from this page and that its checksum matches. Then open **Terminal** and run these two lines. The first removes the download quarantine flag from CleanCode only. The second opens the app.

```bash
xattr -dr com.apple.quarantine /Applications/CleanCode.app
open /Applications/CleanCode.app
```

**Windows** The installer is unsigned, so SmartScreen may show an “Unknown publisher” warning.
