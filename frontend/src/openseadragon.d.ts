import "openseadragon";
declare module "openseadragon" {
  interface Options {
    drawer?: "canvas" | "webgl" | "html";
  }
}
