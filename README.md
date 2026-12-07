# 留学面经工作台 · 部门共享版

香港 / 澳门 / 新加坡院校面经的团队共享工作台：输入专业名称自动调取面经、结构化展示、生成邮件草稿；团队成员随时录入，**全员页面实时同步**。

- 零依赖：只用 Node.js 内置模块，**无需 `npm install`、无需数据库**。
- 数据统一存服务器 `data/entries.json`（首次运行自动写入 3 条示例数据，可在页面一键删除）。
- 实时同步：服务器用 SSE 推送变更，另加 20 秒轮询兜底（兼容部分公司代理）。

## 目录结构

```
mianjing-workbench/
├── server.js          # 服务器（启动入口，唯一的后端）
├── package.json       # 仅用于 npm start 快捷方式 / pm2，非必需
├── public/
│   └── index.html     # 前端页面（由服务器托管）
└── data/
    └── entries.json   # 面经数据（运行时自动创建，记得备份）
```

## 一、准备

服务器上安装 Node.js（LTS 版，建议 18 或 20）：
- 官网 https://nodejs.org/ 下载 Windows 安装包（.msi）或 Linux 用包管理器安装。
- 验证：`node -v`

## 二、部署与启动

1. 把整个 `mianjing-workbench` 文件夹拷贝到服务器（例如 `D:\apps\mianjing-workbench` 或 `/opt/mianjing-workbench`）。
2. 在该文件夹内运行：

```bash
node server.js
```

3. 看到启动提示后，浏览器打开 `http://服务器IP:3000`（本机测试用 `http://localhost:3000`）。
4. 把该地址发给部门同事即可，**所有人看到的是同一份实时数据**。

> 换端口：`PORT=8080 node server.js`（Windows PowerShell：`$env:PORT=8080; node server.js`）。

## 三、让同事能访问

- **同一内网 / VPN**：直接用服务器内网 IP（如 `http://192.168.1.20:3000`）。需在服务器防火墙放行端口（Windows：`netsh advfirewall firewall add rule name="mianjing" dir=in action=allow protocol=TCP localport=3000`）。
- **需要外网访问**：在公司路由器/网关做端口映射，或放在反向代理（nginx/IIS）后。**建议开启访问密码或加 HTTPS**（见下）。

## 四、安全（可选但建议）

开启一个共享访问密码（HTTP Basic）：

```bash
# Linux / macOS
ACCESS_PASSWORD=你的密码 node server.js

# Windows PowerShell
$env:ACCESS_PASSWORD="你的密码"; node server.js
```

环境变量一览：

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `3000` | 端口 |
| `HOST` | `0.0.0.0` | 监听地址，`127.0.0.1` 表示仅本机 |
| `ACCESS_USER` | `team` | 登录用户名 |
| `ACCESS_PASSWORD` | 空 | 设置后开启 Basic 认证 |

> 注意：Basic 认证配合 HTTP 明文传输并不加密，若暴露在公网，建议在 nginx 后加 HTTPS 证书。

## 五、后台常驻 / 开机自启

让 `node server.js` 关掉终端后仍在跑、开机自动恢复：

**方案 A：pm2（跨平台，推荐）**

```bash
npm i -g pm2
pm2 start server.js --name mianjing
pm2 save
pm2 startup   # 按提示执行它输出的命令
```

**方案 B：Windows 用 NSSM 注册为服务**

```bash
nssm install mianjing "C:\Program Files\nodejs\node.exe" "D:\apps\mianjing-workbench\server.js"
nssm start mianjing
```

之后到「服务」里即可看到 `mianjing` 服务，设为自动启动。

**方案 C：Linux systemd**（写一个 `/etc/systemd/system/mianjing.service`）

```ini
[Unit]
Description=Mianjing Workbench
After=network.target

[Service]
WorkingDirectory=/opt/mianjing-workbench
ExecStart=/usr/bin/node server.js
Restart=always

[Install]
WantedBy=multi-user.target
```

然后 `systemctl enable --now mianjing`。

## 六、数据备份

只需备份一个文件：`data/entries.json`。可配合计划任务 / cron 定期拷贝：

```bash
# Linux 示例（每天 3 点备份）
0 3 * * * cp /opt/mianjing-workbench/data/entries.json /backup/mianjing-$(date +\%F).json
```

## 七、常见问题

- **页面显示「无法连接服务器」**：确认 `node server.js` 在运行、端口一致、防火墙已放行。
- **改了数据别人没更新**：正常情况下 1 秒内自动刷新；若公司代理屏蔽 SSE，20 秒轮询会兜底，稍等即可。
- **想加更多成员/权限/账号**：当前是「一个部门一个共享空间 + 可选密码」。如需分角色、审计、按账号区分，需要升级到带数据库的版本，可再迭代。

## 与单文件原型的区别

| | 单文件 `interview-workbench.html` | 本目录（共享版） |
|---|---|---|
| 数据存储 | 浏览器 localStorage | 服务器 `data/entries.json` |
| 多人共享 | 需手动导出/导入 | 自动实时同步 |
| 部署 | 双击打开 | 服务器 `node server.js` |
| 适用 | 单人/演示 | 部门多人日常使用 |
