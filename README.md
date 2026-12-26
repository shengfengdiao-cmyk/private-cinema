# 私人影院 · Private Cinema

一款纯前端、零上传、抖音沉浸式浏览体验的私人影院 Web 应用。代码可安心托管在公开的 GitHub Pages，而你的所有照片、视频与隐私密码均 100% 留存在你自己的本地设备中。

## 核心特性

- **抖音式全屏上下滑动**：支持视频与照片混排刷屏、触屏手势 / 滚轮 / 键盘（`↑`/`↓` 切换、`Space` 暂停、`←`/`→` 快进、`M` 静音、`F` 完整/铺满、`H` 纯净模式、`L` 一键锁屏）、倍速播放、进度条拖动、双击红心收藏。
- **本地文件夹直读（零拷贝）**：基于浏览器 File System Access API，直接读取本地影库文件夹；按一级子文件夹名自动识别为不同「人物」，并支持自动识别 `avatar.jpg` / `cover.jpg` 为人物头像（同时提供 Safari / Firefox / 移动端兼容目录选择）。
- **人物影集与个人主页**：每个人物都有独立主页（头像、简介、标签、视频/照片/喜欢分类、3:4 作品网格，点击任意作品直接进入全屏刷屏）。
- **网页上传归档**：点底部 `+` 即可创建人物或上传照片/视频；连接桌面本地目录时直接写入对应人物硬盘文件夹，无目录权限时自动保存到浏览器本地 IndexedDB。
- **隐私密码锁**：支持 4 位或 6 位 PIN 密码（本地加盐迭代 SHA-256 校验）、一键锁屏（瞬间暂停音视频 + 伪装标签页标题）、无操作自动锁屏、切换标签页自动锁屏。

## 推荐本地文件夹结构

```text
我的私人影院/
├── 林夕/               ← 自动识别为人物「林夕」
│   ├── avatar.jpg      ← 可选：自动作为人物头像
│   ├── 01.mp4
│   └── 02.jpg
└── 苏禾/               ← 自动识别为人物「苏禾」
    └── 夜景.mp4
```

## 隐私安全说明（关于公开 GitHub 仓库）

- **GitHub 公开仓库里只存放网页前端代码**（`.gitignore` 也已默认屏蔽所有图片与视频扩展名，防止误提交）。
- 任何人打开你的 GitHub Pages 链接都只能看到空白的影院外壳，完全无法访问你本地硬盘上的任何媒体文件或浏览记录。

## 本地运行

```bash
npm install
npm run dev
```

## 部署到 GitHub Pages（生成专属链接）

1. 在 GitHub 新建一个公开仓库（例如 `private-cinema`）。
2. 在本项目目录下执行：

```bash
git init
git add .
git commit -m "feat: initial private cinema"
git branch -M main
git remote add origin https://github.com/<你的用户名>/private-cinema.git
git push -u origin main
```

3. 打开 GitHub 仓库页面 -> **Settings** -> **Pages** -> **Build and deployment** -> **Source** 选择 **GitHub Actions**。
4. 等待约 1 分钟部署完成后，即可通过 `https://<你的用户名>.github.io/private-cinema/` 访问你的私人影院！
