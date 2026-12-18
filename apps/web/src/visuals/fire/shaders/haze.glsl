#version 300 es
// Refraction of background light above the coals.
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D room;
uniform vec2 screen, origin;
uniform float phase,heat,scale;
void main(){
    vec2 p=(uv-origin)*screen/(min(screen.x,screen.y)*scale);
    float plume=exp(-dot(p*vec2(7.,4.)-vec2(0.,.48),p*vec2(7.,4.)-vec2(0.,.48)))*smoothstep(-.02,.04,p.y);
    float wave=sin(p.y*79.-phase*4.+sin(p.x*34.+p.y*23.-phase));
    vec2 offset=vec2(wave,.35*sin(p.x*39.+phase))*2.7/1080.*min(screen.x,screen.y)/screen;
    color=texture(room,uv+offset*plume*heat);
}
