#version 300 es
// Living room, stone firebox and reflected firelight.
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec3 camera, origin;
uniform vec2 light;
uniform bool wetWindow;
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
float shadow(vec2 p,vec2 lamp) {
    float visibility=1.;
    for(int i=1;i<=10;i++) {
        float t=float(i)/11.;
        vec2 q=mix(p,lamp,t);
        float obstacle=box(q-vec2(0,.401),vec2(.368,.019));
        obstacle=min(obstacle,abs(arch(q))+.002);
        visibility=min(visibility,smoothstep(-.008,.005+.036*t,obstacle));
    }
    return mix(.39,1.,visibility);
}
void main() {
    float zoom=camera.z/2.5;
    float sx=max(aspect,1.)*zoom;
    vec2 scale=vec2(sx,zoom/min(aspect,1.));
    vec2 p=(uv-origin.xy)*scale;
    p.x+=(origin.x-camera.x)*sx;
    vec2 lamp=(light-origin.xy)*scale;
    vec2 world=p;
    float soft=.0055;
    float plaster=noise(world*13.)*.66+noise(world*32.+7.)*.34;
    float height=.0016*plaster;
    vec3 material=vec3(.67,.54,.42)*(.79+.16*plaster);
    float depth=.20;
    // The skewed sash and reveal sit in the plaster, behind the lamp.
    vec2 pane=p-vec2(.51,.23);
    pane.y+=.075*pane.x;
    float windowFrame=box(pane,vec2(.133,.195));
    float glass=box(pane,vec2(.119,.181));
    material=mix(material,vec3(.22,.16,.12),mask(windowFrame,soft));
    vec3 reflection=vec3(.14,.20,.27)*(.72+.42*noise(pane*12.))+vec3(.32,.13,.045)*
        exp(-18.*length(pane+vec2(.079,.11)))*(1.-windowOpen);
    material=mix(material,reflection,mask(glass,soft));
    float sash=min(abs(pane.x)-.004,abs(pane.y-.02)-.005);
    material=mix(material,vec3(.105,.085,.067),mask(glass,soft)*mask(sash,soft));

    vec2 shelf=p-vec2(.91,.095);
    if(box(shelf,vec2(.19,.29))<0.) {
        vec2 cell=vec2((shelf.x+.19)*49.,(shelf.y+.29)*7.);
        float book=hash(floor(cell));
        float spine=mask(fract(cell.y)-(.44+.42*book),.045)*smoothstep(.02,.18,fract(cell.x));
        material=mix(vec3(.09,.073,.06),mix(vec3(.22,.105,.068),vec3(.16,.23,.21),book),spine);
        material=mix(material,vec3(.34,.21,.13),mask(fract(cell.y)-.055,.019));
    }
    float shelfDistance=box(shelf,vec2(.197,.30));
    float caseRim=mask(abs(shelfDistance)-.006,.0025);
    material=mix(material,vec3(.39,.245,.14)*(.65+.25*noise(p*97.)),caseRim);
    float sill=mask(box(pane+vec2(.003,.195),vec2(.149,.009)),.003);
    material=mix(material,vec3(.38,.275,.195),sill);
    vec2 stand=p-vec2(.57,.015);
    float shade=max(abs(stand.x)-(.048-.28*stand.y),abs(stand.y-.024)-.045);
    float lampShape=min(shade,min(box(stand+vec2(0,.112),vec2(.004,.095)),
                                   length((stand+vec2(0,.205))*vec2(1.,3.))-.038));
    material=mix(material,vec3(.235,.147,.10)*(.80+.2*cos(stand.x*520.)),mask(lampShape,soft));
    material += vec3(.012,.019,.027)*mask(glass,soft);
    float panel=mask(p.y+.06,.004);
    float trim=exp(-abs(p.y+.061)*270.);
    float panelEdge=abs(fract(p.x*3.4+.11)-.5);
    float panelInset=smoothstep(.025,.055,panelEdge)*smoothstep(.012,.024,abs(p.y+.08));
    material=mix(material,vec3(.28,.205,.157)*(.63+.34*panelInset+.7*trim+.14*noise(p*vec2(64.,7.))),panel);
    float ceiling=smoothstep(.55,.605,p.y-.012*p.x+.007*(plaster-.5));
    float cornice=.42*exp(-abs(p.y-.565-.012*p.x)*102.);
    material=mix(material,vec3(.29,.26,.24),ceiling)+vec3(.25,.22,.18)*cornice;
    float floorMask=mask(p.y+.21-.025*p.x,soft);
    float groundZ=1./max(.19,.12-p.y);
    vec2 ground=vec2(p.x*groundZ,groundZ);
    vec2 stoneUV=ground*vec2(2.15,2.85);
    float course=floor(stoneUV.y);
    stoneUV.x+=.43*course+.33*hash(vec2(course,9.));
    vec2 joint=.5-abs(fract(stoneUV)-.5);
    float seam=smoothstep(.002,.021,min(joint.x,joint.y));
    float stoneNoise=noise(ground*18.)*.64+.36*noise(ground*53.);
    vec3 slate=mix(vec3(.20,.17,.15),vec3(.39,.30,.22),hash(floor(stoneUV)))
                *(.69+.56*stoneNoise)*(.66+.34*seam);
    vec2 textile=mat2(.997,-.078,.078,.997)*(ground-vec2(.18,1.56));
    vec2 rugSize=vec2(.59,1.00);
    float hem=min(rugSize.x-abs(textile.x),rugSize.y-abs(textile.y));
    float yarn=noise(textile*vec2(220.,128.));
    float rug=smoothstep(-.013,.002,hem+.008*(yarn-.5));
    float wear=noise(textile*6.)*.67+.33*noise(textile*21.);
    vec2 repeatUV=textile*vec2(3.2,2.6);
    repeatUV.x+=.5*mod(floor(repeatUV.y),2.);
    vec2 motif=abs(fract(repeatUV)-.5);
    float diamond=motif.x+.86*motif.y;
    float dye=exp(-abs(diamond-.29)*31.)+.7*exp(-abs(diamond-.12)*43.);
    float border=exp(-abs(hem-.032)*104.)+.84*exp(-abs(hem-.125)*83.);
    float braid=exp(-abs(hem-.078-.018*sin(55.*(textile.x+textile.y)))*89.);
    vec3 wool=mix(vec3(.25,.135,.099),vec3(.49,.38,.245),clamp(dye+border+.58*braid,0.,1.));
    float guard=smoothstep(.034,.052,hem)*(1.-smoothstep(.109,.13,hem));
    wool=mix(wool,vec3(.16,.18,.16),guard*(1.-braid)*.86);
    wool=mix(wool,vec3(.16,.14,.12),.65*(1.-smoothstep(.04,.11,diamond)));
    wool=mix(wool,vec3(.27,.20,.16),smoothstep(.43,.81,wear)*.52);
    material=mix(material,mix(slate,wool*(.72+.48*yarn),rug),floorMask);
    float stonePlane=0.;
    switch(surround) {
    case 1: {
        float grit=noise(p*98.)*.65+noise(p*246.)*.35;
        float fracture=noise(p*39.+3.);
        vec2 q=p + vec2(.015,.009)*(vec2(noise(p*19.),fracture)-.5)+.003*(grit-.5);
        float mouth=arch(q);
        float body=box(q-vec2(0,.097),vec2(.335,.286));
        float face=mask(body,.002);
        float inside=face*mask(mouth,.0018);
        float row=floor(((q.y+.22)/.073+.19*sin((q.y+.22)*41.)));
        vec2 cell=vec2(q.x/(.095+.095*hash(vec2(row,15)))+.47*row+.24*hash(vec2(row,7)),((q.y+.22)/.073+.19*sin((q.y+.22)*41.)));
        float voussoir=step(.085,q.y)*mask(mouth-.076,.002)*step(0.,mouth);
        if(voussoir>.5) {
            cell=vec2(atan(q.y-.105,q.x)*5.45,mouth/.076);
        }
        vec2 seam=(.5-abs(fract(cell)-.5))*vec2(.125,.073);
        float edge=min(seam.x,seam.y)-.002*fracture;
        float block=smoothstep(.001,.009,edge);
        float strata=noise(q*vec2(30.,156.)+fracture);
        float mineral=hash(floor(cell)+17.);
        float grain=.31+.25*hash(floor(cell))+.20*strata+.32*grit;
        float soot=1.-.44*exp(-9.*abs(q.x))*smoothstep(.18,.37,q.y);
        vec3 stone=mix(vec3(.105,.081,.063),mix(vec3(.49,.49,.50),vec3(.65,.52,.39),mineral)*grain*grain,block)*soot;
        material=mix(material,stone,face);
        height=mix(height,.0065*(.56+.9*mineral)*block+.0019*strata+.0018*grit,face);
        vec3 brick=vec3(.43,.235,.145)*(.49+.35*strata+.26*block);
        brick*=.68+.26*noise(q*59.)+.28*noise(q*15.);
        brick*=1.-.52*exp(-abs(mouth)*53.);
        vec2 projected=q-lamp;
        float offset=(projected.x+.10+.22*projected.y)/(.021+.22*max(0.,projected.y));
        float occlusion=exp(-offset*offset);
        brick*=1.-.32*occlusion*(1.-smoothstep(.04,.26,projected.y));
        float reveal=1.-smoothstep(.004,.053,-mouth);
        float flue=smoothstep(.09,.29,q.y)*exp(-abs(q.x)*3.3);
        brick*=1.-.53*flue;
        float returnLight=.42+.42*clamp(-q.x/.232,-1.,1.)+.30*strata;
        brick=mix(brick,vec3(.29,.145,.065)*returnLight*(.44+.56*block),reveal);
        material=mix(material,brick*(1.-.72*smoothstep(-.04,.26,q.y)),inside);
        depth=mix(depth,.083,face);
        depth=mix(depth,.15,inside);
        float mantel=box(q-vec2(0,.399),vec2(.374,.023));
        float timberGrain=noise(q*vec2(14.,305.)+fracture);
        float bevel=exp(-abs(q.y-.379)*215.);
        float ogee=exp(-abs(q.y-.388)*285.)-.46*exp(-abs(q.y-.395)*220.);
        vec3 shelfWood=vec3(.40,.235,.12)*(.53+.52*timberGrain+.25*grit+1.4*bevel+ogee);
        material=mix(material,shelfWood,mask(mantel,.002));
        float nearEdge=-.158+.018*p.x;
        float top=mask(abs(p.x)-(.31-.30*p.y),.002)*
                  smoothstep(nearEdge-.003,nearEdge+.003,p.y)*
                  (1.-smoothstep(-.013,.002,p.y));
        float fascia=mask(abs(p.x)-.36,.002)*mask(abs(p.y-nearEdge+.014)-.014,.002);
        float chips=noise(q*vec2(118.,187.));
        vec3 slab=vec3(.32,.23,.16)*(.59+.52*fracture+.22*chips);
        float rear=smoothstep(-.16,-.02,q.y);
        material=mix(material,slab*(1.-.39*rear),top);
        material=mix(material,slab*(.52+.47*exp(-abs(p.y-nearEdge)*230.)),fascia);
        height=mix(height,.0011*fracture,top);
        depth=mix(depth,.061,top);
        stonePlane=max(face,max(top,fascia));
        break;
    }
    default: break;
    }
    vec3 ray=vec3(lamp-p,depth+origin.z*.35);
    vec2 slope=vec2(dFdx(height)/dFdx(p.x),dFdy(height)/dFdy(p.y));
    vec3 normal=normalize(vec3(-clamp(slope,vec2(-2.),vec2(2.)),1.));
    float incidence=.15+.85*max(dot(normal,normalize(ray)),0.);
    float attenuation=1./(1.+dot(ray,ray)/(radius*radius));
    vec3 key=mix(vec3(.79,.225,.07),vec3(1.,.51,.205),attenuation);
    float visibility=1.;
    if(shadows && surround==1 && stonePlane<.5) visibility=shadow(p,lamp);
    if(shadows && surround==1){
        float spread=.012+.12*abs(p.y);
        float transverse=(p.x-lamp.x)/(.8+1.5*abs(p.y))+.09*lamp.y;
        vec2 iron=(transverse-vec2(-.128,.128))/spread;
        float projected=max(exp(-iron.x*iron.x),exp(-iron.y*iron.y));
        visibility*=1.-.50*projected*smoothstep(.035,.14,abs(p.y));
    }
    vec3 ambient=vec3(.043,.047,.058)*(.88+.12*plaster);
    vec3 c=ambient*(.52+material)+power*(2.18+.86*stonePlane)*key*material*attenuation*incidence*visibility;
    vec2 fromFloor=(p-vec2(lamp.x+.09,-.18))*vec2(2.4,3.8);
    float bounce=1./(1.+dot(fromFloor,fromFloor));
    c+=power*material*vec3(.31,.125,.054)*bounce*(1.-stonePlane)*(1.-floorMask);
    float cheek=smoothstep(.331,.35,p.x)*(1.-smoothstep(.373,.396,p.x))*
                smoothstep(-.19,-.17,p.y)*(1.-smoothstep(.389,.41,p.y));
    c*=1.-.53*cheek;
    float rough=.64*noise(ground*3.7)+.36*noise(ground*11.7);
    float walk=max(0.,-.20-p.y);
    vec2 pool=vec2((p.x-lamp.x+.052*(rough-.5))/(.27+.38*walk),walk/.37);
    float radiance=1./(1.+dot(pool,pool)*2.8);
    c+=power*floorMask*material*vec3(1.38,.67,.26)*radiance*visibility;
    c+=power*vec3(.24,.084,.027)*exp(-abs(arch(p))*96.)*smoothstep(.01,.20,p.y)*(.40+.60*plaster);
    if(surround==1){
        float archDistance=arch(p);
        float innerFace=exp(-abs(archDistance-.017)*22.)*smoothstep(.017,.095,p.y);
        float underside=exp(-abs(p.y-.376)*163.)*mask(abs(p.x)-.372,.008);
        float hearthEdge=exp(-abs(p.y+.158-.018*p.x)*153.)*mask(abs(p.x)-.358,.007);
        float spill=(.89*innerFace+2.3*underside+1.9*hearthEdge)*attenuation;
        c+=power*material*vec3(1.54,.48,.12)*spill*visibility;
    }
    float floorReflection=exp(-pool.x*pool.x*1.6-pool.y*pool.y*.80);
    c+=power*floorMask*(1.-rug)*vec3(.051,.022,.008)*floorReflection*(.31+.69*rough)*seam;
    float windowGlow=mask(glass,soft)*(1.-mask(sash,soft))*(1.-mask(lampShape,soft));
    c+=vec3(.009,.018,.032)*windowGlow*(.70+.30*noise(pane*vec2(23.,4.)))*(.72+.28*pane.y/.181);
    float veil=exp(-length((p-lamp-vec2(.012,.10))*vec2(6.5,4.7)));
    c+=power*.005*vec3(1.,.44,.19)*veil;
    float chimney=mask(abs(p.x)-.338,.008)*smoothstep(.42,.45,p.y);
    float sootTrail=chimney*exp(-abs(p.x+.02)*5.2)*exp(-1.5*max(0.,p.y-.43));
    c*=1.-.33*sootTrail;
    c+=power*vec3(.016,.006,.002)*chimney*exp(-4.*abs(p.y-.45));
    if(wetWindow) {
        vec2 wallRay=(p-lamp-vec2(.17,.015))*vec2(2.8,4.7);
        float plasterBounce=exp(-dot(wallRay,wallRay))*(1.-stonePlane)*(1.-floorMask)
                         *(1.-mask(glass,.004))*(1.-mask(lampShape,.004));
        vec2 floorRay=(p-lamp-vec2(.03,-.33))*vec2(2.5,3.8);
        float floorBounce=floorMask*exp(-dot(floorRay,floorRay))*(.50+.50*rough);
        c+=power*material*vec3(.39,.17,.052)*(plasterBounce+floorBounce*(1.+rug*.52));
        float shadeFace=mask(shade,.003)*(1.-smoothstep(-.044,.023,stand.x));
        c+=power*shadeFace*vec3(.15,.051,.014)*(.60+.40*cos(stand.x*520.));
        float wood=.72+.28*noise(p*vec2(34.,170.));
        float behindLamp=1.-mask(lampShape,.003);
        float rebate=mask(windowFrame,.003)*(1.-mask(glass,.003))*behindLamp;
        float chamfer=exp(-abs(windowFrame+.004)*390.);
        c+=rebate*(wood*vec3(.052,.026,.012)+chamfer*vec3(.14,.081,.039));
        float sillAcross=behindLamp*(1.-smoothstep(.143,.153,abs(pane.x+.003)));
        float sillY=pane.y+.198;
        c*=1.-sillAcross*.48*exp(-abs(sillY+.018)*94.);
        c+=sillAcross*wood*(vec3(.13,.068,.035)*exp(-abs(sillY-.006)*240.)
                           +vec3(.065,.086,.102)*exp(-abs(sillY-.010)*420.));
        vec2 table=p-vec2(.57,-.207);
        float top=box(table,vec2(.13,.009));
        float apron=box(table+vec2(0.,.015),vec2(.119,.013));
        float legs=box(vec2(abs(table.x)-.105,table.y+.093),vec2(.007,.073));
        vec2 feet=vec2((abs(table.x-.010)-.105)/.024,(table.y+.167)/.008);
        vec2 castShadow=(table-vec2(.045,-.166))*vec2(7.,61.);
        c*=1.-floorMask*(.51*exp(-dot(feet,feet))+.21*exp(-dot(castShadow,castShadow)));
        float oak=mask(min(top,min(apron,legs)),.003);
        vec3 timber=vec3(.075,.035,.017)*wood*(.72+.7*power);
        c=mix(c,timber,oak);
        c+=mask(top,.003)*exp(-abs(table.y-.007)*260.)*vec3(.24,.116,.048)*wood;
        vec2 foot=(table-vec2(.016,.006))*vec2(21.,145.);
        c*=1.-.79*exp(-dot(foot,foot));
        c*=1.-.32*mask(top,.003)*exp(-abs(table.y-.004)*130.)*
                 exp(-pow(abs(table.x-.038)/.051,2.));
        float base=length((stand+vec2(0.,.205))*vec2(1.,3.))-.038;
        c=mix(c,vec3(.06,.040,.024)+vec3(.19,.109,.043)*exp(-abs(base+.005)*180.),
              mask(base,.002));
        float stem=mask(box(stand+vec2(0.,.112),vec2(.0038,.088)),.002);
        c=mix(c,vec3(.086,.056,.031)+vec3(.16,.078,.025)*exp(-abs(stand.x+.003)*350.),stem);
        float cone=exp(-abs(stand.x)/(.035+.26*max(0.,-stand.y)))
                   *smoothstep(-.21,-.135,stand.y)*(1.-smoothstep(-.035,-.008,stand.y));
        c+=vec3(.077,.037,.014)*cone*(1.-stem);
        float shadeRim=mask(shade,.003)*exp(-abs(shade+.002)*190.);
        float left=1.-smoothstep(-.037,.004,stand.x);
        c+=shadeRim*(power*left*vec3(.29,.103,.031)
                    +(1.-left)*vec3(.065,.092,.13));
        c+=mask(top,.003)*vec3(.060,.078,.099)*smoothstep(.012,.13,table.x);
        c+=stem*exp(-abs(stand.x-.002)*590.)*vec3(.032,.050,.073);
    }
    float seat=uv.y+.034*uv.x-.050-.012*noise(vec2(uv.x*7.,seed));
    vec3 upholstery=vec3(.015,.018,.023)+power*vec3(.083,.039,.017)*exp(-abs(seat)*105.);
    c=mix(c,upholstery,mask(seat,.026*clamp(1./zoom,1.,2.)));
    float ign=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    float exposure=mix(1.05,1.58,smoothstep(.018,.075,dot(c,vec3(.2126,.7152,.0722))));
    if(wetWindow) {
        float shadow=1.-smoothstep(.03,.15,dot(c,vec3(.2126,.7152,.0722)));
        float second=fract(52.9829189*fract(dot(gl_FragCoord.yx+vec2(23.,71.),
                                                vec2(.06711056,.00583715))));
        // Dither at the quarter-exposure target's quantization step.
        color=vec4(c*exposure*.25+mix(ign-.5,ign-second,shadow)/255.,1.);
        return;
    }
    color=vec4(c*exposure*.25+(ign-.5)/255.,1.);
}
