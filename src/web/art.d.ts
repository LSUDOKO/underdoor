/** Pictures are built into the script, so that no view ever asks the web host for one. */
declare module "*.webp" {
  const dataUrl: string;
  export default dataUrl;
}
