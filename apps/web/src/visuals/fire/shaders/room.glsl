#version 300 es
// Living room, stone firebox and reflected firelight.
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec3 camera, origin;
uniform vec2 light;
uniform float aspect, power, radius, seed, windowOpen;
uniform int surround;
uniform bool shadows;

float hash(vec2 p) {
    vec3 a = fract(vec3(p.xyx + seed) * vec3(.1031,.11369,.13787));
    a += dot(a,a.yzx + 19.19);
    return fract((a.x+a.y)*a.z);
}
float noise(vec2 p) {
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float box(vec2 p, vec2 size) {
    vec2 d=abs(p)-size;
    return length(max(d,0.))+min(max(d.x,d.y),0.);
}
float mask(float d,float blur) { return 1.-smoothstep(-blur,blur,d); }
float arch(vec2 p) {
    return length(vec2(p.x,max(p.y-.105,0.) )*vec2(1.,1.21))-.232;
}
float chair(vec2 uvp) {
    vec2 q=(uvp-vec2(1.05,-.08))*vec2(1.,.96);
    q.y+=q.x*.42;
    return length(q*vec2(.88,1.3))-.335;
}
float shadow(vec2 p,vec2 lamp,vec2 scale) {
    float visibility=1.;
    for(int i=1;i<=10;i++) {
        float t=float(i)/11.;
        vec2 q=mix(p,lamp,t);
        float obstacle=box(q-vec2(0,.401),vec2(.368,.019));
        obstacle=min(obstacle,abs(arch(q))+.002);
        float seat=chair(q/scale+vec2(camera.x,origin.y));
        visibility=min(visibility,smoothstep(-.008,.005+.036*t,min(obstacle,seat)));
    }
    return mix(.39,1.,visibility);
}
void main() {
    float zoom=clamp(camera.z/2.5,.75,1.5);
    float sx=max(aspect,.87)*zoom;
    vec2 scale=vec2(sx,zoom);
    vec2 p=(uv-origin.xy)*scale;
    p.x+=(origin.x-camera.x)*sx;
    vec2 lamp=(light-origin.xy)*scale;
    vec2 world=p;
    float soft=.0055;
    float plaster=noise(world*13.)*.66+noise(world*32.+7.)*.34;
    float height=.007*plaster;
    vec3 material=vec3(.67,.54,.42)*(.60+.54*plaster);
    float depth=.20;
    // The skewed sash and reveal sit in the plaster, behind the lamp.
    vec2 pane=p-vec2(.43,.23);
    pane.y+=.075*pane.x;
    float windowFrame=box(pane,vec2(.133,.195));
    float glass=box(pane,vec2(.119,.181));
    material=mix(material,vec3(.22,.16,.12),mask(windowFrame,soft));
    vec3 reflection=vec3(.075,.12,.15)+vec3(.32,.13,.045)*
        exp(-18.*length(pane+vec2(.079,.11)))*(1.-windowOpen);
    material=mix(material,reflection,mask(glass,soft));
    float sash=min(abs(pane.x)-.004,abs(pane.y-.02)-.005);
    material=mix(material,vec3(.105,.085,.067),mask(glass,soft)*mask(sash,soft));

    vec2 shelf=p-vec2(.805,.095);
    if(box(shelf,vec2(.19,.29))<0.) {
        vec2 cell=vec2((shelf.x+.19)*49.,(shelf.y+.29)*7.);
        float book=hash(floor(cell));
        float spine=mask(fract(cell.y)-(.44+.42*book),.045)*smoothstep(.02,.18,fract(cell.x));
        material=mix(vec3(.09,.073,.06),mix(vec3(.22,.105,.068),vec3(.16,.23,.21),book),spine);
        material=mix(material,vec3(.34,.21,.13),mask(fract(cell.y)-.055,.019));
    }
    vec2 stand=p-vec2(.48,.015);
    float shade=max(abs(stand.x)-(.048-.28*stand.y),abs(stand.y-.024)-.045);
    float lampShape=min(shade,min(box(stand+vec2(0,.112),vec2(.004,.095)),
                                   length((stand+vec2(0,.205))*vec2(1.,3.))-.038));
    material=mix(material,vec3(.13,.105,.079),mask(lampShape,soft));
    float floorMask=mask(p.y+.21-.025*p.x,soft);
    vec2 floorUV=vec2(p.x/max(.17,.28-p.y),1./max(.17,.28-p.y));
    float fiber=noise(floorUV*vec2(6.,87.));
    float rug=mask(box((floorUV-vec2(.38,1.70))*vec2(.55,1.),vec2(.70,.206)),.012);
    float weave=abs(fract(floorUV.x*12.+floorUV.y*24.)-.5);
    vec3 floorMat=mix(vec3(.33,.21,.14),vec3(.29,.145,.105)*(.8+.55*weave),rug);
    material=mix(material,floorMat*(.69+.38*fiber),floorMask);

    float stonePlane=0.;
    switch(surround) {
    case 1: {
        float grit=noise(p*98.)*.65+noise(p*246.)*.35;
        float fracture=noise(p*39.+3.);
        vec2 q=p+.007*(vec2(grit,fracture)-.5);
        float mouth=arch(q);
        float body=box(q-vec2(0,.097),vec2(.335,.286));
        float face=mask(body,.002);
        float inside=face*mask(mouth,.0018);
        float row=floor((q.y+.22)/.073);
        vec2 cell=vec2(q.x/.125+.47*row+.24*hash(vec2(row,7)),(q.y+.22)/.073);
        float voussoir=step(.085,q.y)*mask(mouth-.076,.002)*step(0.,mouth);
        if(voussoir>.5) {
            cell=vec2(atan(q.y-.105,q.x)*5.45,mouth/.076);
        }
        vec2 seam=(.5-abs(fract(cell)-.5))*vec2(.125,.073);
        float edge=min(seam.x,seam.y);
        float block=smoothstep(.001,.009,edge);
        float strata=noise(q*vec2(30.,156.)+fracture);
        float grain=.31+.25*hash(floor(cell))+.20*strata+.32*grit;
        float soot=1.-.44*exp(-9.*abs(q.x))*smoothstep(.18,.37,q.y);
        vec3 stone=mix(vec3(.38,.275,.185),vec3(.69,.58,.47)*grain,block)*soot;
        material=mix(material,stone,face);
        height=mix(height,.009*block+.005*strata+.003*grit,face);
        vec3 brick=vec3(.43,.235,.145)*(.49+.35*strata+.26*block);
        material=mix(material,brick*(1.-.72*smoothstep(-.04,.26,q.y)),inside);
        depth=mix(depth,.083,face);
        depth=mix(depth,.15,inside);
        float mantel=box(q-vec2(0,.399),vec2(.374,.023));
        float ledge=box(q-vec2(0,-.183),vec2(.365,.033));
        float lip=mask(min(mantel,ledge),.0025);
        float bevel=exp(-abs(q.y-.379)*215.)+exp(-abs(q.y+.154)*175.);
        material=mix(material,vec3(.46,.305,.19)*(.62+.45*strata+1.55*bevel),lip);
        height=mix(height,.003*strata,lip);
        stonePlane=max(face,lip);
        break;
    }
    default: break;
    }
    vec3 ray=vec3(lamp-p,depth+origin.z*.35);
    vec2 slope=vec2(dFdx(height)/dFdx(p.x),dFdy(height)/dFdy(p.y));
    vec3 normal=normalize(vec3(-clamp(slope,vec2(-2.),vec2(2.)),1.));
    float incidence=.23+.77*max(dot(normal,normalize(ray)),0.);
    float attenuation=1./(1.+dot(ray,ray)/(radius*radius));
    vec3 key=mix(vec3(.79,.225,.07),vec3(1.,.51,.205),attenuation);
    float visibility=1.;
    if(shadows && surround==1 && stonePlane<.5) visibility=shadow(p,lamp,scale);
    vec3 ambient=vec3(.027,.034,.043)*(.69+.31*plaster);
    vec3 c=ambient*(.60+material)+power*1.9*key*material*attenuation*incidence*visibility;
    float veil=exp(-length((p-lamp-vec2(.012,.10))*vec2(6.5,4.7)));
    c+=power*.017*vec3(1.,.44,.19)*veil;
    float seat=chair(uv);
    vec3 upholstery=vec3(.015,.018,.023)+power*vec3(.083,.039,.017)*exp(-abs(seat)*105.);
    c=mix(c,upholstery,mask(seat,.009));
    float ign=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    color=vec4(c*.25+(ign-.5)/255.,1.);
}
