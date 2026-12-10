// Stylesheets are imported as text (Bun "with { type: 'text' }") and injected by UiStyles.
declare module "*.css" {
  const css: string
  export default css
}
