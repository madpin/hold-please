#version 300 es
// Four bilinear taps per octave, in quarter-exposure scene space.
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D scene;
uniform bool prefilter;
void main(){
 vec2 d=.85/vec2(textureSize(scene,0));
 vec3 c=.25*(texture(scene,uv+d).rgb+texture(scene,uv-d).rgb+
             texture(scene,uv+vec2(d.x,-d.y)).rgb+texture(scene,uv+vec2(-d.x,d.y)).rgb);
 float l=max(max(c.r,c.g),c.b);
 float knee=clamp(l-.08,0.,.16);
 color=vec4(prefilter ? c*max(l-.16,knee*knee/.32)/max(.001,l) : c,1.);
}
