#version 300 es // Shoulder roll-off, atmospheric glow and fine film grain.
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D scene, atmosphere;
uniform float frame,grain;
float hash(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
void main(){
 vec3 c=texture(scene,uv).rgb*4.;
 vec3 halo=textureLod(atmosphere,uv,4.5).rgb*4.;
 c+=max(halo-.36,0.)*.13;
 c*=1.-.38*dot(uv-.5,uv-.5);
 c*=mix(vec3(.91,.99,1.06),vec3(1.055,1.,.96),smoothstep(.12,1.,dot(c,vec3(.26,.64,.1))));
 c=c*(1.26*c+.25)/(c*(1.26*c+.54)+.105);
 vec2 p=gl_FragCoord.xy+mod(frame,127.);
 color=vec4(c+(hash(p)-hash(p.yx+51.32))/255.+(hash(floor(p*.7))-.5)*grain*(1.4-dot(c,vec3(.2126,.7152,.0722))),1.);
}
