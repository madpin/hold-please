#version 300 es
// Refraction and depth-dependent defocus of the room behind the fuel.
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
    vec2 sampleUV=uv+offset*plume*heat;
    float wall=smoothstep(.30,.48,abs(p.x))+.5*smoothstep(.35,.50,p.y);
    float foreground=1.-smoothstep(.055,.20,uv.y);
    float aperture=(.34+1.15*wall+3.6*foreground)*clamp(scale,.7,2.4);
    vec2 radius=aperture/vec2(textureSize(room,0));
    color=texture(room,sampleUV)*.28;
    color+=.18*texture(room,sampleUV+radius*vec2(.87,.41));
    color+=.18*texture(room,sampleUV+radius*vec2(-.87,-.41));
    color+=.18*texture(room,sampleUV+radius*vec2(.41,-.87));
    color+=.18*texture(room,sampleUV+radius*vec2(-.41,.87));
}
