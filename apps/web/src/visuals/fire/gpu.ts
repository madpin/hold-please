// WebGL programs and RGBA8 targets owned by individual fire passes.
export function program(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
) {
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const handle = gl.createProgram();
  if (!handle) throw Error("Fire program allocation failed");
  const bindProgram = gl.useProgram.bind(gl, handle);
  const shaders = [vertex, fragment].map((source, i) => {
    const shader = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER);
    if (!shader) throw Error("Fire shader allocation failed");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(handle, shader);
    return shader;
  });
  gl.linkProgram(handle);
  let ready = false;
  const locations = new Map<string, WebGLUniformLocation | null>();
  return {
    use() {
      if (!ready) {
        if (
          parallel &&
          !gl.getProgramParameter(handle, parallel.COMPLETION_STATUS_KHR)
        )
          return false;
        if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
          throw new Error(
            [
              gl.getProgramInfoLog(handle),
              ...shaders.map((s) => gl.getShaderInfoLog(s)),
            ].join("\n"),
          );
        }
        ready = true;
      }
      bindProgram();
      return true;
    },
    loc(name: string) {
      if (!locations.has(name))
        locations.set(name, gl.getUniformLocation(handle, name));
      return locations.get(name) ?? null;
    },
    destroy() {
      gl.deleteProgram(handle);
      for (const shader of shaders) gl.deleteShader(shader);
    },
  };
}

export function target(gl: WebGL2RenderingContext) {
  const texture = gl.createTexture();
  const framebuffer = gl.createFramebuffer();
  if (!texture || !framebuffer) throw Error("Fire target allocation failed");
  let width = 0,
    height = 0;
  return {
    texture,
    bind(w: number, h: number) {
      w = Math.max(1, Math.floor(w));
      h = Math.max(1, Math.floor(h));
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      if (width !== w || height !== h) {
        width = w;
        height = h;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA8,
          w,
          h,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          null,
        );
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.TEXTURE_2D,
          texture,
          0,
        );
      }
      gl.viewport(0, 0, w, h);
    },
    destroy() {
      gl.deleteFramebuffer(framebuffer);
      gl.deleteTexture(texture);
    },
  };
}
