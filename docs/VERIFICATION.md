# 验证说明

当前网页版使用 GTE，MCP 插件位于 project/plugins。源码测试、静态检查和构建命令见 [工程 README](../README.md)。插件的独立测试见 [插件 README](../plugins/README.md)。真实制品及验证边界见 [发布记录](../../release/RELEASE.md)。

本候选保留测试代码、测试样例及 red-green.mjs 故障复现脚本。截图、录屏、历史运行日志和浏览器录屏工具由开发目录单独管理。运行浏览器录屏测试前可用 npx playwright install ffmpeg 安装工具。
