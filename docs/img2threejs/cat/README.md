# 猫咪三维重建说明

这一目录保存 `public/cat.jpg` 的 img2threejs 重建证据和质量验收记录。最终网页角色
由 `components/easter-egg/createCatDimensionModel.ts` 在浏览器中程序化构建，不依赖
GLB 文件，也不会把 `cat.jpg` 或 `cat-cutout.png` 当作平面贴到场景中。

## 产物

- `assessment.json`：单图可行性、比例、朝向、遮挡和未知区域评估。
- `anatomy.json` / `anatomy-overlay.png`：角色解剖和关键部位标记。
- `detail-inventory.json` / `detail-grid/`：必须保留的局部特征清单。
- `pbr/`：毛发和靴子材质的 albedo、AO、height、normal、roughness 证据。
- `object-sculpt-spec.json`：img2threejs 2.1 对象规范，包含 28 个语义部件、10 组材质、
  动作节点、碰撞体、附着关系、视角要求和八阶段验收历史。
- `reviews/`：前视图、后侧视图、参考对比图和分层视觉评分。

## 运行时结构

`createCatDimensionModel.ts` 负责几何、材质、语义节点、轻量 idle 动作与资源释放；
`CatReliefScene.tsx` 负责相机、环境贴图、ACES 色调映射、灯光、软阴影、粒子和手势
驱动的角色根节点变换；`GestureCatExperience.tsx` 负责 MediaPipe Hands、鼠标与触摸
输入映射。

珍珠项链和腰部饰边使用 `InstancedMesh`，重复几何与材质尽量复用；像素比被限制以
控制 GPU 压力，整个 3D 模块通过 React `lazy` 按需加载。

## 重新生成规范

修改 `assessment.json` 后执行：

```bash
npm run cat3d:spec
```

该命令会重建 `object-sculpt-spec.json` 的基础内容。它不会自动修改
`createCatDimensionModel.ts`，也不会凭一张图片生成真实扫描网格；需要按照新规范调整
程序化几何，并重新完成浏览器多视角验收。重新生成基础规范会重置现有验收历史，建议
先备份需要保留的 review 数据。

## 替换猫咪参考图

1. 用拥有合法使用权的新图替换 `public/cat.jpg`。
2. 生成背景透明、只保留角色的 `public/cat-cutout.png`。
3. 重新完成单图评估、解剖标注、细节清单与 PBR 证据提取。
4. 更新 `assessment.json`，运行 `npm run cat3d:spec`。
5. 按新角色修订 `createCatDimensionModel.ts` 的部件、比例、材质和附着关系。
6. 在真实浏览器中至少检查前视、侧视和后侧视，再更新 `reviews/`。
7. 运行 `npm run check` 和 `npm run build`。

## 质量边界

当前实现是适合实时 WebGL 手势互动的风格化实体角色。头部、耳朵、面颊、躯干、
四肢、靴子、服装和饰品都具有真实几何厚度；但单张正面图片无法提供可靠背面信息，
所以背面按角色结构对称推断。毛发采用程序化 PBR 纹理而非高成本逐根毛发模拟。
