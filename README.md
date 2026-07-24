# MOVE SYNC 跟练动作挑战

这是一个面向线下互动活动的浏览器跟练挑战。用户在摄像头前跟随
`dance.mp4` 完成动作，MediaPipe Pose 在本地浏览器中识别人体姿态，
按示范视频的同一时间点实时比较动作，并在结束后计算总分、完成度、
分阶段表现和活动积分。

## 功能结构

- `scripts/extract_pose.py`：离线分析示范视频，提取 33 个关键点、归一化坐标、
  关节角度、置信度和时间戳；短暂丢帧会线性插值，长时间识别失败会丢弃。
- `lib/pose/runtime.ts`：初始化浏览器端 MediaPipe Pose Landmarker，优先 GPU，
  不可用时降级到 CPU，并允许检测最多两人。
- `lib/pose/geometry.ts`：身材/距离归一化、关节角度、镜像匹配和时间插值。
- `lib/pose/scoring.ts`：综合关节角度、相对位置、身体朝向，输出手臂、腿部、
  躯干和总分，并生成实时动作提示。
- `lib/pose/settlement.ts`：完成度、三阶段表现、评级和积分结算。
- `components/challenge/ChallengeApp.tsx`：摄像头、骨骼绘制、倒计时、暂停、
  重试、异常处理、结算界面以及 GSAP / Anime.js 动效。
- `components/easter-egg/GestureCatExperience.tsx`：独立全屏“裸眼 3D”猫咪彩蛋，
  负责手势映射、鼠标/触摸降级以及摄像头释放。
- `components/easter-egg/CatReliefScene.tsx`：Three.js WebGL 透明角色浮雕，
  负责轮廓厚度、动态光照、景深推进、光环和空间粒子。
- `lib/hands/runtime.ts`：加载本地 MediaPipe Hand Landmarker，最多识别两只手，
  同样支持 GPU 优先、CPU 降级。

界面采用全屏 58:42 上下双画面：上方为教练示范，下方为用户摄像头。实时评分、
动作提示、进度和控制按钮均为悬浮 HUD，不占用视频空间。GSAP 负责 3D 入场和
阶段弹性转场，Anime.js 负责分数滚动及高分粒子反馈；系统开启“减少动态效果”
时会自动关闭非必要动画。

摄像头视频只在用户设备内参与推理，不会上传或保存。

## 裸眼 3D 手势彩蛋

点击主页面左上角 `MOVE SYNC` 标记即可进入。彩蛋与舞蹈计分完全独立，进入前会
停止主挑战并释放其摄像头；退出彩蛋时也会停止手部识别并释放摄像头。

- 单手左右/上下移动：控制立体角色绕 Y/X 轴旋转。
- 双手之间的距离：控制立体角色缩放。
- 单手拇指与食指捏合：在只有一只手时控制缩放。
- 手掌靠近镜头：根据手掌视觉尺寸估算景深和前后推进。
- 摄像头不可用或权限被拒绝：自动切换至鼠标/触摸模式。鼠标移动控制旋转，
  滚轮控制缩放和景深；触屏可双指拉伸。

手部模型和图片均存放在 `public` 目录，运行时不依赖模型 CDN。

## 本地运行

```bash
npm install
npm run dev
```

浏览器打开终端显示的本地地址。摄像头能力要求 `localhost` 或 HTTPS。

## 替换示范视频

1. 用新文件替换项目根目录的 `dance.mp4`。
2. 同步覆盖 `public/dance.mp4`。
3. 安装一次离线分析依赖：

   ```bash
   python -m pip install -r scripts/requirements-pose.txt
   ```

4. 重新生成标准动作数据：

   ```bash
   python scripts/extract_pose.py dance.mp4 \
     --output public/data/dance.pose.json \
     --interval-ms 100
   ```

5. 重新运行 `npm run build` 和 `npm test`。

可用参数：

- `--interval-ms`：采样间隔，默认 100ms（10 次/秒）；动作越快可适当降低。
- `--min-visibility`：关键点最低平均置信度，默认 0.42。
- `--max-interpolation-gap-ms`：允许插值的最大丢帧区间，默认 600ms。

生成文件的 `summary` 会记录检测帧、插值帧、丢弃帧和覆盖率，可用于判断新视频
是否适合评分。建议示范视频固定机位、全身入镜、背景简洁且始终只有一人。

## 调整评分与积分

所有常用规则集中在 `lib/pose/config.ts`：

- `weights`：手臂、腿部、躯干权重。
- `components`：关节角度、相对位置、朝向在每个部位分数中的占比。
- `thresholds`：角度、归一化距离和朝向误差阈值。
- `feedback`：实时评价档位。
- `points.minimumCompletionForPoints`：允许发放积分的最低完成度，默认 50%。
- `points.tiers`：达到最低完成度后，最终分数对应的积分和评级。

当前评分会先以髋部中心和躯干长度归一化，降低身高、身材比例和离镜头距离的影响；
同时比较直接动作与左右镜像动作，适合用户把示范当作镜子跟随。

## 已知限制

- 单目摄像头的深度信息是估计值，正对镜头的前后动作区分弱于侧向动作。
- 浏览器性能会影响识别帧率；低性能设备会自动使用较少的有效采样，但视频时间同步
  和最终完成度仍按实际有效样本计算。
- 多人判断基于 MediaPipe 返回的人体数量；严重遮挡时可能只识别到一人。
- 积分当前只在结算页展示，没有连接会员账户或活动后端。
