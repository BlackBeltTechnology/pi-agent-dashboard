/**
 * Roles plugin i18n catalog — UNPREFIXED leaf keys.
 *
 * The generated plugin registry imports the `catalog` named export (declared
 * as `i18nCatalog` in package.json's `pi-dashboard-plugin` manifest) and the
 * shell merges it under `plugin.roles.*`. Component code resolves keys via the
 * scoped `useT()` hook, which auto-prefixes `plugin.roles.`.
 *
 * zh-CN and hu MUST keep parity (identical key sets). {var} placeholders are
 * preserved verbatim so `t(key, vars)` can interpolate.
 *
 * See change: make-all-ui-text-i18n.
 */
export const catalog = {
  "zh-CN": {
    noModelAssigned: "未分配模型",
    roleRefThinking: "思考",
    statusDetached: "已分离",
    statusDangling: "角色未分配，保留上一个模型",
    levelDropped: "思考级别 {level} 不受 {model} 支持，因此已丢弃该级别。",
    rolesHeading: "角色",
    rolesSubheading: "全局角色 → 模型分配",
    setupBanner: "尚未设置任何角色 — 请在下方为某个角色分配模型以立即设置。",
    addModel: "+ 添加模型",
    addCustomRole: "+ 添加自定义角色",
    customRoleNamePlaceholder: "自定义角色名称…",
    cancelAddCustomRole: "取消添加自定义角色",
    pickModelForRole: "为此角色选择模型",
    setModelForRole: "为 @{role} 设置模型",
    unsaved: "未保存",
    removeCustomRoleLabel: "移除自定义角色 @{role}",
    removeCustomRoleConfirm: "移除自定义角色 @{role}？这将从每个预设中删除它。",
    roleWriteFailed: "角色更改失败：{error}",
    presetNamePlaceholder: "预设名称…",
    deletePresetLabel: "删除预设 {name}",
    deletePresetTitle: '删除预设 "{name}"',
    deletePresetConfirm: '删除预设 "{name}"？此操作无法撤销。',
    builtinGroup: "内置",
    customGroup: "自定义",
    assignModelTo: "分配模型给",
    customRoleHelp: "自定义角色。流程和代理通过 @{role} 请求它。",
    presetNameExists: "已存在名为 {name} 的预设。",
    presetInUse: "使用中",
    liveRolesTab: "当前角色",
    liveRolesStatus: "当前角色。更改将应用于新会话。",
    presetStatusInUse: "使用中。更改将应用于新会话。",
    presetStatusNotInUse: "未使用。编辑仅保留在 {name} 中。",
    usePreset: "使用此预设",
    newPreset: "新建预设",
    saveOrDiscardFirst: "请先保存或放弃",
  },
  hu: {
    noModelAssigned: "Nincs modell hozzárendelve",
    roleRefThinking: "gondolkodás",
    statusDetached: "Leválasztva",
    statusDangling: "A szerep nincs hozzárendelve, az utolsó modell marad",
    levelDropped: "A(z) {level} gondolkodási szintet a(z) {model} nem támogatja, ezért a szint elhagyva.",
    rolesHeading: "Szerepek",
    rolesSubheading: "globális szerep → modell hozzárendelések",
    setupBanner:
      "Még nincs beállított szerep — állítsd be most úgy, hogy alább modellt rendelsz egy szerephez.",
    addModel: "+ Modell hozzáadása",
    addCustomRole: "+ Egyéni szerep hozzáadása",
    customRoleNamePlaceholder: "egyéni-szerep-név…",
    cancelAddCustomRole: "Egyéni szerep hozzáadásának megszakítása",
    pickModelForRole: "Válassz modellt ehhez a szerephez",
    setModelForRole: "Állíts be modellt a(z) @{role} szerephez",
    unsaved: "Nincs mentve",
    removeCustomRoleLabel: "@{role} egyéni szerep eltávolítása",
    removeCustomRoleConfirm:
      "Eltávolítod a(z) @{role} egyéni szerepet? Ez minden előbeállításból törli.",
    roleWriteFailed: "A szerepmódosítás sikertelen: {error}",
    presetNamePlaceholder: "előbeállítás neve…",
    deletePresetLabel: "{name} előbeállítás törlése",
    deletePresetTitle: '"{name}" előbeállítás törlése',
    deletePresetConfirm: 'Törlöd a(z) "{name}" előbeállítást? Ez nem vonható vissza.',
    builtinGroup: "Beépített",
    customGroup: "Egyéni",
    assignModelTo: "Modell hozzárendelése ehhez:",
    customRoleHelp: "Egyéni szerep. A folyamatok és ügynökök @{role} néven kérik.",
    presetNameExists: "Már van {name} nevű előbeállítás.",
    presetInUse: "Használatban",
    liveRolesTab: "Élő szerepek",
    liveRolesStatus: "Élő szerepek. A módosítások az új munkamenetekre érvényesek.",
    presetStatusInUse: "Használatban. A módosítások az új munkamenetekre érvényesek.",
    presetStatusNotInUse: "Nincs használatban. A szerkesztések a(z) {name} előbeállításban maradnak.",
    usePreset: "Előbeállítás használata",
    newPreset: "Új előbeállítás",
    saveOrDiscardFirst: "Előbb mentsd vagy vesd el",
  },
};
