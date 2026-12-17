#version 300 es // Shoulder roll-off, atmospheric glow and fine film grain.
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D scene, glow0, glow1, glow2;
uniform bool bloomEnabled;
uniform float frame,grain,strike;
float hash(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
void main(){
 vec3 c=texture(scene,uv).rgb*4.;
 if(strike>0.){
   vec2 shift=(uv-.5)*.004*strike;
   c.r=texture(scene,uv+shift).r*4.;
   c.b=texture(scene,uv-shift).b*4.;
 }
 if(bloomEnabled) c+=.36*texture(glow0,uv).rgb+.55*texture(glow1,uv).rgb+.8*texture(glow2,uv).rgb;
 c*=1.-.38*dot(uv-.5,uv-.5);
 c*=mix(vec3(.91,.99,1.06),vec3(1.055,1.,.96),smoothstep(.12,1.,dot(c,vec3(.26,.64,.1))));
 c=c*(1.26*c+.25)/(c*(1.26*c+.54)+.105);
 vec2 p=gl_FragCoord.xy+mod(frame,127.);
 color=vec4(c+(hash(p)-hash(p.yx+51.32))/255.+(hash(floor(p*.7))-.5)*grain*(1.4-dot(c,vec3(.2126,.7152,.0722))),1.);
}
