// WebGL context lifecycle for all fire passes on the stage canvas.
export function watchContext(
  canvas: EventTarget,
  gl: Pick<WebGL2RenderingContext, "isContextLost"> | null,
  onLost: () => void,
  onRestore: () => void,
) {
  let lost = false;
  function lose(event: Event) {
    event.preventDefault();
    if (lost) return;
    lost = true;
    onLost();
  }
  function restore() {
    if (!lost) return;
    lost = false;
    onRestore();
  }
  canvas.addEventListener("webglcontextlost", lose);
  canvas.addEventListener("webglcontextrestored", restore);
  return {
    get lost() {
      return lost || Boolean(gl?.isContextLost());
    },
    destroy() {
      canvas.removeEventListener("webglcontextlost", lose);
      canvas.removeEventListener("webglcontextrestored", restore);
    },
  };
}
