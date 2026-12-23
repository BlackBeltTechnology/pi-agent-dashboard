/* True when WebGL is emulated on the CPU (SwiftShader, llvmpipe, WARP): no GPU,
   blocked GPU, VMs and crawlers. Animating there keeps the main thread busy
   non-stop, so visitors get a janky page and automated reviewers report it as
   unresponsive. Both backgrounds then draw one still frame instead.
   An unknown renderer (masked by privacy settings) counts as hardware. */
export function isSoftwareRenderer(gl) {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}
