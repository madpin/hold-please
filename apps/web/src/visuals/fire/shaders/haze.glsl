#version 300 es
// Refraction and depth-dependent defocus of the room behind the fuel.
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D room;
uniform vec2 screen, origin;
uniform float phase,heat,scale,motionWeight;
void main(){
    vec2 p=(uv-origin)*screen/(min(screen.x,screen.y)*scale);
    float plume=exp(-dot(p*vec2(7.,4.)-vec2(0.,.48),p*vec2(7.,4.)-vec2(0.,.48)))*smoothstep(-.02,.04,p.y);
    float wave=sin(p.y*79.-phase*4.+sin(p.x*34.+p.y*23.-phase));
    vec2 offset=vec2(wave,.35*sin(p.x*39.+phase))*2.7/1080.*min(screen.x,screen.y)/screen;
    vec2 sampleUV=uv+offset*plume*heat;
    float floorWalk=max(0.,-.13-p.y);
    float surroundDistance=length(vec2(p.x*1.35,max(0.,p.y-.08)));
    float rearDepth=1.+.62*smoothstep(.22,.62,surroundDistance);
    float depth=rearDepth/(1.+2.4*floorWalk*floorWalk+4.0*pow(floorWalk,4.));
    depth*=mix(.48,1.,smoothstep(.0,.073,uv.y));
    float coc=clamp(2.2*abs(1./depth-1.)*sqrt(scale),.20,7.);
    vec2 pixel=coc/vec2(textureSize(room,0));
    vec4 sum=texture(room,sampleUV);
    const float goldenAngle=2.39996323;
    for(int i=0;i<12;i++){
        float k=float(i)+.5;
        vec2 disc=sqrt(k/12.)*vec2(cos(k*goldenAngle),sin(k*goldenAngle));
        sum+=texture(room,sampleUV+pixel*disc);
    }
    color=motionWeight==1. ? sum/13. : mix(texture(room,uv),sum/13.,motionWeight);
}
