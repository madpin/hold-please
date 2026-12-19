// Cached timber, clinker and lifecycle heat targets.
import { program, target } from "./flame";
import type { CreatePass, Pass } from "./types";

const heatSource = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec4 lifecycle;
float hash(vec2 p){
    vec3 a=fract(p.xyx*vec3(.1031,.11369,.13787));
    a+=dot(a,a.yzx+19.19);
    return fract((a.x+a.y)*a.z);
}
float noise(vec2 p){
    vec2 i=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
void main(){
    float heat=lifecycle.x,mass=lifecycle.y,phase=lifecycle.z,seed=lifecycle.w;
    float n=noise(uv*vec2(8.,3.)+seed);
    float pockets=.55+.47*n+.17*noise(uv*vec2(17.,8.)+vec2(phase*.15,seed));
    float core=1.-smoothstep(.08,.58,length((uv-vec2(.48,.43))*vec2(1.,.51)));
    float breath=.94+.09*sin(phase*1.37+n*7.)+.045*sin(phase*.73+uv.x*9.);
    float radiant=clamp((.12+.92*sqrt(heat))*pockets*(.55+.48*core)*breath,0.,1.);
    float charred=clamp(.19+.52*heat+.55*(1.-mass)+.23*n,0.,1.);
    float ash=clamp((1.-mass)*.85+(1.-radiant)*.22+.25*n-.14,0.,1.);
    color=vec4(radiant,charred,ash,1.);
}`;

export function lifecyclePhase(time: number, updatesPerSecond: number) {
  return Math.floor(time * updatesPerSecond) / updatesPerSecond;
}

const createLogs: CreatePass = (gl, sources) => {
  const heat = program(gl, sources.vertex, heatSource);
  const logs = program(gl, sources.vertex, sources.log);
  const field = target(gl);
  const layer = target(gl);
  let previous = "";
  return {
    draw(frame) {
      const { uniforms: u, housing, tier, time, seed } = frame;
      const scale = tier === 2 ? 1 : 0.5;
      const w = Math.max(1, Math.round(frame.width * scale));
      const h = Math.max(1, Math.round(frame.height * scale));
      const phase = lifecyclePhase(time, tier === 2 ? 8 : 4);
      const [x, y] = housing.light;
      const key = [
        w,
        h,
        phase,
        tier,
        x,
        y,
        seed,
        u.fire.size,
        u.logRadius,
        u.logShift,
        u.fuel.coal,
        u.projection,
        u.heat,
        u.mass,
      ].join(",");
      if (key === previous) return;
      if (!logs.use() || !heat.use()) return;
      const seedOffset = (seed >>> 0) % 1021;
      gl.disable(gl.BLEND);
      field.bind(96, 48);
      gl.uniform4f(heat.loc("lifecycle"), u.heat, u.mass, phase, seedOffset);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      logs.use();
      layer.bind(w, h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, field.texture);
      gl.uniform1i(logs.loc("lifecycle"), 0);
      const short = Math.min(w, h);
      gl.uniform2f(logs.loc("viewScale"), w / short, h / short);
      gl.uniform2f(logs.loc("lightPos"), x + u.logShift, y);
      const span = Math.min(
        0.25 + 0.21 * u.fire.size,
        (w / short) * (0.92 * Math.min(x, 1 - x) + 0.03),
      );
      gl.uniform1f(logs.loc("span"), span * u.projection * 0.75);
      gl.uniform1f(logs.loc("radius"), 0.11 + 0.25 * u.logRadius);
      gl.uniform1f(logs.loc("mass"), u.mass);
      gl.uniform1f(logs.loc("coal"), u.fuel.coal);
      gl.uniform1f(logs.loc("seed"), seedOffset);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindTexture(gl.TEXTURE_2D, null);
      frame.textures.set("log", layer.texture);
      previous = key;
    },
    destroy() {
      heat.destroy();
      logs.destroy();
      field.destroy();
      layer.destroy();
    },
  };
};
export const passes: Partial<Record<Pass, CreatePass>> = { log: createLogs };
