# MOVE SYNC：基于 MediaPipe 的双人实时跟练对战

MOVE SYNC 是一个面向线下互动活动、健身课程和体感游戏场景的浏览器端双人动作对战项目。
两位玩家分别站在摄像头画面左右两侧，同时跟随示范视频完成动作。系统使用 MediaPipe Pose
实时识别两套人体姿态，将双方动作分别与示范视频相同时间点的标准动作进行比较，并实时给出
独立分数、动作提示和双色骨骼可视化。挑战结束后会展示双方总分、完成度、分阶段表现和最终胜者。

项目还包含一个与主流程完全解耦的手势互动彩蛋：用户可以用双手控制 3D 猫咪角色的
旋转、缩放和前后推进。

![MOVE SYNC 项目预览](./public/og.png)

## 目录

- [在线预览](#在线预览)
- [主要功能](#主要功能)
- [技术栈](#技术栈)
- [运行要求](#运行要求)
- [快速开始](#快速开始)
- [使用方式](#使用方式)
- [系统工作原理](#系统工作原理)
- [评分与积分规则](#评分与积分规则)
- [替换示范视频](#替换示范视频)
- [3D 手势彩蛋](#3d-手势彩蛋)
- [项目结构](#项目结构)
- [常用命令](#常用命令)
- [配置说明](#配置说明)
- [测试与持续集成](#测试与持续集成)
- [隐私与安全](#隐私与安全)
- [常见问题](#常见问题)
- [已知限制](#已知限制)
- [贡献指南](#贡献指南)
- [开源许可与素材说明](#开源许可与素材说明)

## 在线预览

[打开 MOVE SYNC 在线版本](https://move-sync-dance.mumingchen0536.chatgpt.site)

在线版本当前使用 ChatGPT 身份验证。首次访问时可能需要先完成登录。直接从 GitHub
下载并在本地启动不需要账户，也不需要配置 API Key。

## 主要功能

### 标准动作视频分析

- 使用 MediaPipe Pose 对 `dance.mp4` 按固定时间间隔提取 33 个人体关键点。
- 保存原始关键点、归一化关键点、关节角度、可见度和时间戳。
- 对短时间姿态识别失败进行线性插值，对长时间失败片段进行过滤。
- 将结果保存为 `public/data/dance.pose.json`，运行时可直接复用。
- 提供 Python 脚本，替换视频后可重新生成标准动作数据。

### 双人实时摄像头对战

- 调用用户摄像头并在浏览器本地运行 MediaPipe Pose，同时识别两名玩家。
- 以镜像画面的左右固定赛道稳定区分红队和蓝队，并绘制红色、蓝色双色骨骼。
- 同屏展示示范视频、双人画面、双方实时得分、独立动作反馈和挑战进度。
- 以示范视频 `currentTime` 为统一时间基准，同步查询标准动作帧。
- 支持前置摄像头镜像匹配、身体尺度归一化和相机距离归一化。
- 支持两人同时入镜；单人缺席时只停止缺席赛道的采样，不影响另一位玩家继续得分。

### 动作评分与积分

- 综合关节角度、归一化关键点位置和身体朝向计算动作相似度。
- 分别计算手臂、腿部和躯干得分，并支持独立权重。
- 自动比较原动作和左右镜像动作，选择更合理的匹配结果。
- 实时反馈包括“手臂再抬高一点”“膝盖再弯一点”“动作很标准”等。
- 结算页并排展示双方最终得分、完成度、三个阶段表现和最佳部位，并明确显示胜者或平局。
- 双方完成度均不足 50% 时本局不判定胜负，避免过早结束造成错误获胜。
- 所有常用阈值、权重和积分档位集中在一个配置文件中。

### 沉浸式活动界面

- 全屏双画面布局，上方为教练示范，下方为用户摄像头。
- 使用 GSAP 实现页面入场、阶段切换和弹性转场。
- 使用 Anime.js 实现分数滚动、粒子爆发和高分反馈。
- 支持开始、倒计时、暂停、继续、重试、退出和结算。
- 适配桌面端活动大屏，并包含基础响应式布局。
- 遵循 `prefers-reduced-motion`，用户要求减少动画时会关闭非必要动效。

### 独立 3D 手势彩蛋

- 使用 MediaPipe Hand Landmarker 识别单手或双手。
- 按 img2threejs 的 code-first 流程，将单张猫咪参考图重建为 28 个语义部件组成的程序化
  三维角色；运行时不再把原图作为平面或浮雕显示。
- 使用 Three.js WebGL 渲染真实头部、面颊、挤出耳朵、躯干、四肢、靴子、蝴蝶结、
  珍珠和服装体积，并提供 PBR 材质、软阴影、环境光照、轮廓光、光环和粒子场。
- 水平移动控制 Y 轴大角度环绕，垂直移动控制 X 轴旋转。
- 双手距离或单手捏合控制缩放，手掌靠近镜头控制前后推进。
- 摄像头不可用时自动提供鼠标和触摸控制。
- 彩蛋按需加载，不增加主挑战首屏的 Three.js 执行开销。

## 技术栈

| 分类 | 技术 | 用途 |
| --- | --- | --- |
| 应用框架 | Next.js 16、React 19 | 页面结构、组件状态和客户端交互 |
| 编程语言 | TypeScript 5.9 | 类型安全的前端、评分和测试代码 |
| 构建与运行 | Vite 8、vinext、Cloudflare Workers | 本地开发、React Server Components 构建和边缘运行 |
| 人体姿态识别 | `@mediapipe/tasks-vision` Pose Landmarker | 实时人体关键点识别和标准视频离线分析 |
| 手部识别 | `@mediapipe/tasks-vision` Hand Landmarker | 3D 彩蛋的单手、双手关键点识别 |
| 3D 重建 | img2threejs 工作流 | 单图评估、语义部件拆解、程序化几何规范和分阶段视觉验收 |
| 3D 渲染 | Three.js | 程序化实体几何、PBR 材质、阴影、环境光照和空间粒子 |
| 页面动画 | GSAP、`@gsap/react` | 入场、转场、弹性边框和时间线动画 |
| 数据动画 | Anime.js | 数字滚动、反馈脉冲和粒子效果 |
| 视频分析 | Python、MediaPipe、OpenCV、NumPy | 从示范视频生成标准动作数据 |
| 代码质量 | ESLint、TypeScript、Node.js Test Runner | 静态检查、类型检查和自动化测试 |
| 持续集成 | GitHub Actions | 在推送和 Pull Request 时自动安装、检查、构建和测试 |

核心技术文档：

- [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker/web_js)
- [img2threejs](https://github.com/hoainho/img2threejs)
- [Three.js](https://threejs.org/docs/)
- [GSAP](https://gsap.com/docs/v3/)
- [Anime.js](https://animejs.com/documentation/)
- [Next.js](https://nextjs.org/docs)

## 运行要求

### 必需

- Node.js `>= 22.13.0`
- npm（随 Node.js 安装）
- 支持 WebAssembly、WebGL 和 `getUserMedia` 的现代浏览器
- 可用摄像头

推荐使用最新版 Chrome、Edge 或其他 Chromium 浏览器。Safari 可以运行大部分功能，
但不同版本的摄像头权限和 WebGL 行为可能存在差异。

### 可选

只有在替换示范视频并重新生成标准动作数据时才需要：

- Python 3.10 或更高版本
- `scripts/requirements-pose.txt` 中的依赖

### 摄像头安全上下文

浏览器只允许安全上下文访问摄像头：

- 本地开发：使用 `http://localhost:3000`
- 线上部署：必须使用 HTTPS

请不要通过局域网裸 HTTP 地址访问摄像头页面，例如 `http://192.168.x.x:3000`。
这种地址通常无法获得摄像头权限。

## 快速开始

### 1. 克隆项目

```bash
git clone https://github.com/mumingchen0536-hub/mmc.git
cd mmc
```

### 2. 安装依赖

推荐使用锁定版本安装：

```bash
npm ci
```

如果正在修改依赖，可以使用：

```bash
npm install
```

### 3. 启动开发服务

```bash
npm run dev
```

终端出现下面的地址后，在浏览器中打开：

```text
http://localhost:3000/
```

### 4. 允许摄像头权限

首次点击“开始对战”或进入 3D 手势彩蛋时，浏览器会请求摄像头权限。请选择允许。
摄像头画面和姿态数据只在当前浏览器中处理，不会上传到服务器。

## 使用方式

1. 两位玩家站在摄像头前，确保双方都从头到脚完整入镜。
2. 保持光线充足，避免人物背后有强烈逆光。
3. 红队站在镜像画面左侧红色赛道，蓝队站在右侧蓝色赛道，对战过程中不要交换位置。
4. 点击“开始对战”，等待倒计时结束。
5. 跟随上方示范视频完成动作。
6. 根据实时文字反馈调整手臂、腿部或躯干动作。
7. 视频结束后查看双方总分、完成度、分阶段表现和最终胜者。
8. 点击“再来一局”可重新开始对战。

点击页面左上角 `MOVE SYNC` 标记，可以进入独立的 3D 手势彩蛋。

## 系统工作原理

### 1. 离线生成标准动作

```text
dance.mp4
    ↓ OpenCV 定时采样
MediaPipe Pose
    ↓
33 个关键点 + 可见度 + 时间戳
    ↓
身体尺度归一化 + 关节角度计算
    ↓
失败帧过滤 / 短缺口插值
    ↓
public/data/dance.pose.json
```

提取脚本会记录以下信息：

- `durationMs`：示范视频时长。
- `sampleIntervalMs`：标准数据采样间隔。
- `frames[].t`：当前标准帧的时间戳。
- `frames[].l`：原始关键点。
- `frames[].n`：以髋部中心和躯干长度归一化后的关键点。
- `frames[].a`：肩、肘、髋、膝和躯干等关节角度。
- `summary.coverage`：可用标准帧覆盖率。
- `summary.interpolatedFrames`：由插值补全的帧数。

### 2. 浏览器实时识别

浏览器加载本地的 MediaPipe WASM 和模型文件。识别时优先尝试 GPU，初始化失败则降级
到 CPU。为避免推理阻塞页面动画，系统会按照配置的采样间隔节流识别频率。

### 3. 时间同步

示范视频是唯一时间基准。每次有效识别后，系统读取视频播放进度，在标准动作数据中
查找相邻时间戳并进行插值，因此不会依赖摄像头帧率来累计挑战时间。

### 4. 身体归一化与镜像

用户关键点会先完成以下处理：

- 以左右髋部中心作为坐标原点。
- 以躯干长度作为尺度单位。
- 弱化 Z 轴在单目摄像头中的估计误差。
- 同时比较直接动作和左右镜像动作。

这些处理可以降低身高、身材比例、离镜头距离和前置摄像头镜像带来的影响。

## 评分与积分规则

所有规则都在 `lib/pose/config.ts` 中集中配置。

### 部位得分

每个身体部位的相似度由三部分组成：

```text
部位得分 =
  关节角度相似度 × 0.58
  + 关键点相对位置相似度 × 0.32
  + 身体朝向相似度 × 0.10
```

### 实时总分

```text
实时总分 =
  手臂得分 × 0.38
  + 腿部得分 × 0.38
  + 躯干得分 × 0.24
```

低置信度帧会被过滤。通过最低置信度的帧只会受到很小的稳定系数影响，避免光线条件
成为分数的主要决定因素。

### 最终得分

```text
最终得分 =
  挑战期间平均动作得分 × 0.80
  + 动作完成度 × 0.20
```

完成度低于 50% 时不发放积分。默认积分档位如下：

| 最终得分 | 积分 | 评级 |
| ---: | ---: | --- |
| 92–100 | 120 | S · 节拍王者 |
| 84–91 | 95 | A · 动作达人 |
| 72–83 | 70 | B · 活力新星 |
| 55–71 | 45 | C · 潜力选手 |
| 0–54 | 20 | D · 完成挑战 |

挑战过程会按视频时长平均分成“热身起势”“节奏爆发”“收尾定格”三个阶段，分别
统计阶段得分和完成度。

## 替换示范视频

项目内已经包含可以直接运行的示范视频和标准动作数据。替换视频时执行以下步骤。

### 1. 替换视频文件

用同一个新视频覆盖：

```text
dance.mp4
public/dance.mp4
```

浏览器实际加载 `public/dance.mp4`；根目录的 `dance.mp4` 用于离线分析。

建议视频满足：

- 固定机位。
- 全身持续入镜。
- 背景简洁、光线稳定。
- 画面内只有一人。
- 尽量避免大面积遮挡和快速运动模糊。

### 2. 安装 Python 依赖

```bash
python -m pip install -r scripts/requirements-pose.txt
```

Windows 如果没有 `python` 命令，可以尝试：

```powershell
py -m pip install -r scripts/requirements-pose.txt
```

### 3. 生成标准动作数据

```bash
npm run pose:extract
```

等价的完整命令：

```bash
python scripts/extract_pose.py dance.mp4 \
  --output public/data/dance.pose.json \
  --interval-ms 100
```

PowerShell 可以写成一行：

```powershell
python scripts/extract_pose.py dance.mp4 --output public/data/dance.pose.json --interval-ms 100
```

常用参数：

| 参数 | 默认值 | 说明 |
| --- | ---: | --- |
| `--interval-ms` | `100` | 采样间隔；动作越快可适当降低 |
| `--min-visibility` | `0.42` | 标准视频帧的最低平均关键点可见度 |
| `--max-interpolation-gap-ms` | `600` | 允许线性插值的最大识别缺口 |

### 4. 检查生成结果

打开 `public/data/dance.pose.json`，重点检查：

- `summary.coverage` 建议高于 `0.90`。
- 丢弃帧不应集中在关键动作段。
- `durationMs` 应与新视频时长一致。

最后执行：

```bash
npm run check
```

## 3D 手势彩蛋

### 手势映射

| 输入 | 3D 效果 |
| --- | --- |
| 手部水平移动 | 角色绕 Y 轴旋转 |
| 手部垂直移动 | 角色绕 X 轴旋转 |
| 双手距离变化 | 角色缩放 |
| 单手拇指与食指捏合 | 单手模式缩放 |
| 手掌靠近或远离镜头 | 前后推进和景深变化 |

双手模式将角色 Y 轴旋转扩展到约 `±135°`；鼠标/触摸降级模式可达到约 `±165°`，
因此可以直接观察侧面和推断生成的背面结构。

### 鼠标与触摸降级

- 鼠标移动：旋转角色。
- 鼠标滚轮：缩放和景深。
- 单指拖动：旋转角色。
- 双指拉伸：缩放角色。

当前猫咪不是图片平面或 2.5D 浮雕。`createCatDimensionModel.ts` 使用 Three.js
实体几何重建头部、面颊、耳朵、身体、四肢、靴子、服装与饰品，并通过语义根节点
接受手势变换。`public/cat-cutout.png` 只保留为重建参考和质量对照，不会被 3D 场景
作为角色纹理加载。

重建的评估、部件清单、PBR 证据、2.1 版对象规范、前视/后侧视验收截图和替换参考图
流程位于 [`docs/img2threejs/cat/`](./docs/img2threejs/cat/)。

## 项目结构

```text
.
├─ app/
│  ├─ globals.css                    # 全局视觉、响应式和动效样式
│  ├─ layout.tsx                     # 页面元数据和根布局
│  └─ page.tsx                       # 应用入口
├─ components/
│  ├─ challenge/
│  │  └─ ChallengeApp.tsx            # 跟练主流程、摄像头和交互状态
│  └─ easter-egg/
│     ├─ GestureCatExperience.tsx     # 手势识别和输入映射
│     ├─ CatReliefScene.tsx           # Three.js 光照、阴影和交互场景
│     └─ createCatDimensionModel.ts   # 程序化实体猫咪及语义动作节点
├─ docs/img2threejs/cat/              # 重建规范、材质证据和视觉验收记录
├─ lib/
│  ├─ hands/runtime.ts               # Hand Landmarker 初始化
│  └─ pose/
│     ├─ config.ts                   # 评分、阈值和积分配置
│     ├─ draw.ts                     # 骨骼绘制
│     ├─ geometry.ts                 # 归一化、角度和镜像计算
│     ├─ runtime.ts                  # Pose Landmarker 初始化
│     ├─ scoring.ts                  # 实时相似度和反馈
│     ├─ settlement.ts               # 最终结算和阶段统计
│     └─ types.ts                    # 数据结构类型
├─ public/
│  ├─ dance.mp4                      # 浏览器播放的示范视频
│  ├─ data/dance.pose.json           # 可复用标准动作数据
│  ├─ mediapipe/                     # 本地模型与 WASM
│  ├─ cat.jpg                         # 猫咪原始参考图
│  ├─ cat-cutout.png                 # 重建参考与视觉对照，不参与运行时渲染
│  └─ og.png                         # GitHub/社交分享预览图
├─ scripts/
│  ├─ build_cat_dimension_spec.mjs   # 重建对象规范生成器
│  ├─ extract_pose.py                # 标准视频离线分析脚本
│  └─ requirements-pose.txt          # Python 可选依赖
├─ tests/
│  ├─ pose-scoring.test.ts           # 几何、评分、镜像和结算测试
│  └─ rendered-html.test.mjs         # 构建输出和本地资源测试
├─ worker/index.ts                   # Cloudflare Worker 入口
├─ package.json
└─ README.md
```

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 启动本地开发服务 |
| `npm run build` | 生成生产构建 |
| `npm run start` | 启动生产构建 |
| `npm run lint` | 运行 ESLint |
| `npm run typecheck` | 运行 TypeScript 类型检查 |
| `npm test` | 构建并运行全部自动化测试 |
| `npm run check` | 依次运行 lint、类型检查、构建和测试 |
| `npm run pose:extract` | 从根目录 `dance.mp4` 重新生成标准动作数据 |
| `npm run cat3d:spec` | 根据评估数据重新生成猫咪 3D 对象规范 |

## 配置说明

### 评分配置

编辑 `lib/pose/config.ts`：

- `sampleIntervalMs`：实时评分采样间隔。
- `minimumVisibility`：用户姿态最低平均可见度。
- `lostPoseAfterMs`：多长时间未识别到人体后显示丢失提示。
- `maximumReferenceGapMs`：运行时参考帧允许插值的最大时间间隔。
- `weights`：手臂、腿部、躯干总分权重。
- `components`：角度、位置和朝向在部位分数中的权重。
- `thresholds`：角度、归一化距离和朝向误差阈值。
- `feedback`：优秀、良好和接近正确的反馈分界。
- `points`：完成度、最终得分、积分和评级规则。

修改权重时请确保同级权重之和为 `1`。

### 视频与标准数据地址

同一文件中还定义：

```ts
export const standardDataUrl = "/data/dance.pose.json";
export const demoVideoUrl = "/dance.mp4";
```

如果需要支持多套挑战，可以将这两个值改为关卡配置，而不是直接写死。

### 环境变量

本项目本地运行不需要任何环境变量，不需要 OpenAI API Key，也不会调用远程 AI 推理
服务。`.env*` 已被 Git 忽略，后续接入会员系统或积分后端时不要提交真实密钥。

## 测试与持续集成

提交前推荐执行：

```bash
npm run check
```

当前测试覆盖：

- 标准姿态与自身比较应获得高分。
- 相机平移和身体缩放不应明显影响归一化结果。
- 镜像跟练动作可以被接受。
- 参考动作时间插值保持有序且数值有限。
- 完成挑战和空挑战的积分结算。
- 标准动作 JSON 的结构和数值有效性。
- 服务端可正确渲染挑战页面。
- 刷新后示范视频缓存不会锁死开始按钮。
- 必需视频、模型、WASM 和角色参考图存在。
- 3D 彩蛋使用 img2threejs 程序化实体模型、PBR 场景并按需加载。
- 3D 对象规范包含 28 个语义部件，且场景不再加载透明图片平面。

`.github/workflows/ci.yml` 会在每次推送和 Pull Request 时使用 Node.js 22 自动运行
安装、静态检查、类型检查、构建和测试。

## 隐私与安全

- 摄像头视频不会上传或保存。
- 人体和手部识别在浏览器本地执行。
- 项目不收集用户身份、面部图片或动作录像。
- 本地模型和 WASM 文件随项目提供，运行时不依赖模型 CDN。
- 线上部署必须使用 HTTPS。
- 不要把真实密钥写入源代码或提交到 `.env` 文件。

如果后续接入后端积分、排行榜或会员系统，需要重新评估数据最小化、用户授权、存储
周期和当地隐私法规。

## 常见问题

### 摄像头权限被拒绝

1. 点击浏览器地址栏左侧的网站权限图标。
2. 将摄像头改为“允许”。
3. 刷新页面后重新开始。
4. 确认没有其他应用独占摄像头。

### 页面提示摄像头不可用

- 确认通过 `localhost` 或 HTTPS 访问。
- 关闭正在使用同一摄像头的会议软件。
- 在操作系统隐私设置中允许浏览器访问摄像头。
- 尝试更换浏览器或摄像头设备。

### 一直提示未检测到人体

- 后退到全身入镜。
- 增加正面光线。
- 避免穿着与背景颜色完全相同的衣服。
- 确保头部、肩膀、髋部、膝盖和脚踝没有被裁掉。

### 分数明显偏低

- 确认示范视频和标准数据来自同一个视频。
- 重新生成 `dance.pose.json`。
- 检查 `summary.coverage`。
- 适当放宽 `lib/pose/config.ts` 中的误差阈值。
- 快速舞蹈可以缩短采样间隔。

### 3D 彩蛋无法启动

- 检查浏览器是否启用硬件加速和 WebGL。
- 更新显卡驱动或浏览器。
- 使用页面提供的鼠标/触摸模式继续体验。

### 首次加载较慢

仓库内包含 MediaPipe 模型、WASM 和示范视频。首次打开时浏览器需要加载这些本地
资源，后续访问通常会使用缓存。

### `npm ci` 报 Node.js 版本不兼容

执行：

```bash
node --version
```

确保版本不低于 `22.13.0`。使用 nvm、fnm 或 Volta 切换到 Node.js 22 后重新安装。

## 已知限制

- 单目摄像头的 Z 轴和前后深度是估计值，精度弱于二维关节位置。
- 浏览器设备性能会影响姿态推理帧率。
- 严重遮挡时，多人检测可能只返回一个人体。
- 当前积分只在结算页展示，没有连接账户、数据库或排行榜。
- 3D 猫咪是可从正面、侧面和背面观察的实体程序化模型，但输入只有一张正面参考图，
  因此背面结构与不可见细节是对称推断，而非摄影测量结果；细密绒毛也采用性能友好的
  PBR 近似，不等同于离线渲染的逐根毛发。
- 当前只包含单个示范动作关卡；多视频关卡需要增加关卡配置层。
- 浏览器端评分适合互动娱乐，不应作为医疗、康复或专业运动评估工具。

## 贡献指南

欢迎提交 Issue 和 Pull Request。

推荐流程：

1. Fork 仓库并创建功能分支。
2. 保持功能模块边界清晰，避免把评分、摄像头和结算逻辑重新耦合。
3. 新增评分算法时补充 `tests/pose-scoring.test.ts`。
4. 新增本地资源时避免单文件超过 GitHub 的大小限制。
5. 提交前运行 `npm run check`。
6. 在 Pull Request 中说明修改内容、使用场景、验证方式和已知影响。

## 开源许可与素材说明

项目源代码使用 [MIT License](./LICENSE)。

以下文件或目录不自动包含在 MIT 代码许可中：

- `dance.mp4` 和 `public/dance.mp4`
- `public/cat.jpg`
- `public/cat-cutout.png`
- `docs/img2threejs/cat/` 中由上述角色参考图派生的分析图、材质图和对比截图
- `public/og.png` 中包含的项目视觉素材
- `public/mediapipe/` 中的第三方模型和 WASM

这些资源分别受其原作者、提供者或上游项目许可约束。公开部署或二次分发前，请确认
你拥有示范视频和角色图片的使用权。详见
[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
