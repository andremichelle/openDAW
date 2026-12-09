// a plugin editor's styles, compiled into its editor.js
declare module "*.sass?inline" {
    const css: string
    export default css
}
