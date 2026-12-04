// The libraries a plugin's editor.js gets from the host instead of bundling them: the host hands over the studio's own
// instances when it loads the editor (plans/opendaw-plugin-fold.md, section 5.4).
export const SharedModules: ReadonlyArray<string> = ["@opendaw/lib-std", "@opendaw/lib-jsx", "@opendaw/lib-dom", "@opendaw/plugin-ui"]
