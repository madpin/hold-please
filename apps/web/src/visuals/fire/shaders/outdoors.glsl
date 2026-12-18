#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
/* geometry */

vec3 sky(vec2 p) {
    vec3 skyColor=mix(vec3(.094,.16,.245),vec3(.022,.038,.084),smoothstep(.33,1.,uv.y));
    float cloud=grain(p*vec2(4.,15.)+vec2(time*.013,20.));
    skyColor*=.84+.24*cloud;
    vec2 moon=(uv-vec2(aspect.x>aspect.y?.24:.28,.79))*aspect;
    float d=length(moon);
    skyColor+=vec3(.055,.078,.099)*exp(-d*19.);
    float disc=mask(d-.025,.0018);
    float crescent=1.-mask(length(moon-vec2(.01,.008))-.023,.004);
    skyColor+=disc*(.07+.55*crescent)*vec3(.56,.75,.93)*(.69+.41*grain(moon*290.));
    vec2 field=p*95.;
    vec2 cell=floor(field);
    float n=hash(cell+seed);
    vec2 delta=fract(field)-vec2(.18+.64*hash(cell+4.4),.18+.64*hash(cell+1.9));
    float star=exp(-length(delta)*mix(28.,12.,pow(n,8.)));
    skyColor+=step(.981,n)*star*(.38+.23*sin(time*(1.+3.*n)+n*970.))*
              smoothstep(.44,.9,uv.y)*vec3(.81,.88,1.3);
    return skyColor;
}

vec3 treeLine(vec3 base, vec2 q, float density, float depth, vec2 p) {
    float x=q.x*density;
    float cell=floor(x);
    for(int i=-1;i<=1;i++) {
        float id=cell+float(i);
        float n=hash(vec2(id,depth+seed));
        float dx=(x-id-.2-.6*n)/density;
        float foot=-.026+.059*noise(vec2(id*.26,depth));
        float height=mix(.14,.43,hash(vec2(id,depth+9.)))*mix(.65,1.35,depth);
        float y=(q.y-foot)/height;
        if(y>1.015 || y<-.15 || abs(dx)>.17) continue;
        float sway=sin(time*.99+id)*(gust*.016+.003)*y*y;
        float crooked=dx-sway-(n-.5)*y*.039;
        float tips=noise(vec2(y*37.,id*2.7));
        float needles=noise(vec2(y*104.,id*3.1));
        float width=(.017+.056*n)*mix(1.,.04,smoothstep(.04,1.,y))*
                  (.37+.48*tips+.4*needles);
        float fringe=(abs(crooked)-width)*(.89+.25*needles);
        float canopy=mask(fringe,.0045/depth)*smoothstep(.03,.24,y)*mask(y-1.,.012);
        float trunk=mask(abs(crooked)-mix(.012,.002,max(0.,y)),.0025)*mask(y-.88,.03)*
                    smoothstep(-.095,-.038,y);
        float tree=max(canopy,trunk);
        float flameCone=exp(-2.7*abs(p.x+.10)-5.6*max(0.,p.y))*
                        exp(-4.4*sq(p.y-.20));
        float light=lightPower()*flameCone*smoothstep(.65,1.1,depth);
        float bark=trunk>.05 ? noise(vec2(crooked*1120.,y*16.)) : .42;
        vec3 surface=mix(vec3(.036,.064,.094),vec3(.014,.028,.043),smoothstep(.50,1.1,depth));
        surface*=.82+.31*n+.31*tips;
        surface+=light*vec3(.19,.084,.031)*(.48+.62*bark)*
                 (.65+.35*sign((-.1-p.x)*crooked))*mix(.39,1.,trunk);
        base=mix(base,surface,tree*.98);
    }
    return base;
}

vec3 tent(vec3 base, vec2 q, vec2 p) {
    vec2 a=vec2(-.33,.012), b=vec2(-.14,.20), c=vec2(.083,0);
    float roof=abs((q.x<b.x ? q.x-a.x : c.x-q.x)/(q.x<b.x ? .19 : .223));
    float triangle=mask(q.y-(roof*.19+.008),.0035)*smoothstep(-.007,.004,q.y)*
                   smoothstep(-.334,-.32,q.x)*mask(q.x-.082,.0038);
    float backRoof=(q.x+.14)*.264+.196;
    float side=mask(q.y-backRoof,.004)*smoothstep(-.014,.003,q.y)*
               smoothstep(-.145,-.138,q.x)*mask(q.x-(.248-.55*q.y),.004);
    float crease=line(q,b,c);
    float seam=exp(-crease*390.);
    float light=lightPower()*exp(-3.2*length(p*vec2(.68,1.)));
    float fabric=grain(q*vec2(80.,37.));
    vec3 canvas=vec3(.043,.065,.067)+vec3(.61,.285,.10)*light;
    base=mix(base,canvas*(.81+.35*fabric+.24*seam),side);
    float entry=mask(line(q,vec2(-.148,.020),vec2(-.153,.122))-
                      .067*(1.-clamp(q.y/.16,0.,1.)),.004);
    base=mix(base,canvas*(.65+.54*fabric+.36*seam)*(1.-.87*entry),triangle);
    float rope=min(line(q,a+vec2(.006,.021),a-vec2(.095,.023)),line(q,c+vec2(0,.026),c+vec2(.102,-.019)));
    return mix(base,vec3(.24,.17,.10)*(.29+light),mask(rope-.0009,.002)*.68);
}

vec3 ground(vec3 base, vec2 q, vec2 p, float horizon) {
    float down=max(.003,horizon-uv.y);
    float z=.23/(down+.12);
    vec2 soil=vec2(q.x*z,z*.83);
    float fine=grain(soil*vec2(83.,115.)+seed);
    float tufts=smoothstep(.53,.76,grain(soil*vec2(19.,34.)+47.));
    float grit=noise(soil*vec2(366.,371.));
    float banks=grain(soil*8.+seed);
    float power=lightPower();
    vec2 from=p-lightOffset*aspect/zoom;
    float directional=style==3 ? .22+.78*smoothstep(.2,.8,dot(normalize(from+vec2(.0001)),vec2(-.42,-.91))) : 1.;
    float pool=power*directional/(1.+8.0*dot(from*vec2(.88,1.31),from*vec2(.88,1.31)));
    pool*=exp(-1.04*length(from))*smoothstep(-.015,.15,down);
    vec2 footprint=p-vec2(.006,style==2?-.096:style==1?-.038:0.);
    float contact=exp(-1.89*dot(footprint*vec2(2.9,10.6),footprint*vec2(2.9,10.6)));
    float shadow=0.;
    for(int i=0;i<5;i++) {
        float n=hash(vec2(float(i),seed));
        vec2 root=vec2((float(i)-2.)*.128,-.035-.11*n);
        vec2 ray=normalize(root+vec2(lightOffset.x*aspect.x*2.,-.10));
        vec2 r=from-root;
        float t=dot(r,ray);
        float w=abs(r.x*ray.y-r.y*ray.x);
        shadow=max(shadow,exp(-sq(w/(.023+.052*max(0.,t))))*
                   smoothstep(-.021,.038,t)*exp(-max(0.,t)*1.76)*(.62+n*.27));
    }
    vec3 albedo=mix(vec3(.041,.045,.051),vec3(.095,.080,.063),banks)*(1.-.53*tufts);
    float relief=.61+.58*fine+.42*grit;
    if(style>=2) {
        vec2 tile=soil*vec2(5.4,8.1)+.09*noise(soil*27.);
        tile.x+=.5*mod(floor(tile.y),2.);
        vec2 edge=min(fract(tile),1.-fract(tile));
        float joint=smoothstep(.018,.064,min(edge.x,edge.y));
        albedo=mix(vec3(.047,.048,.057),vec3(.102,.102,.107),hash(floor(tile)));
        relief*=.42+.58*joint;
        relief+=.22*exp(-fract(tile.y)*25.);
    }
    vec3 groundColor=albedo*relief*(.72-.45*contact)+
        vec3(.54,.235,.082)*pool*relief*(1.-shadow)*(1.-.91*contact);
    float gritHighlight=smoothstep(.76,.94,grit)*smoothstep(.54,.75,fine);
    groundColor+=pool*gritHighlight*vec3(.21,.105,.034);
    return mix(base,groundColor,smoothstep(-.006,.025,horizon-uv.y));
}

void main() {
    vec2 q=(uv-vec2(.5,.42))*aspect;
    vec2 p=localPoint(uv);
    float horizon=mix(.46,origin.y+.185,.58)+.017*(noise(vec2(q.x*4.,8.))-0.5);
    vec3 scene=sky(uv*aspect);
    float ridge=.025+.056*grain(vec2(q.x*3.,seed));
    scene=mix(scene,vec3(.067,.106,.157),mask(q.y-ridge,.012));
    scene=treeLine(scene,q+vec2(0,-.013),22.,.53,p);
    if(full) scene=treeLine(scene,q+vec2(.154,.013),10.,.79,p);
    scene=treeLine(scene,q+vec2(.08,.042),5.8,1.16,p);
    scene=ground(scene,q,p,horizon);
    if(style==1 || style==0) {
        vec2 tentPoint=q-vec2(aspect.x>aspect.y?-.43:-.23,-.032);
        float foot=exp(-sq((tentPoint.x+.01)*4.4)-sq((tentPoint.y+.01)*74.));
        scene*=1.-.67*foot;
        scene=tent(scene,tentPoint,p);
    }
    float mist=exp(-sq((uv.y-horizon+.028)*13.))*
               grain(vec2(q.x*3.2-time*(.06+.06*gust),q.y*25.))*
               (.22+.23*noise(vec2(q.x*3.,21.)));
    scene=mix(scene,vec3(.132,.167,.189),mist);
    // Defocused near log, including a cut end catching the edge of the firelight.
    vec2 seat=q-vec2(aspect.x>aspect.y ? -.62 : -.41,-.363);
    if(style==2) seat.x=-q.x-(aspect.x>aspect.y ? .70 : .46);
    vec2 head=vec2(.28,.019), tail=vec2(-.68,-.08);
    float seatD=line(seat,head,tail)-.082;
    float seatShade=exp(-sq((seat.y+.09)*12.))*mask(seat.x-.31,.10);
    scene*=1.-.56*seatShade;
    float knots=grain(seat*vec2(24.,79.));
    float seatLit=lightPower()*exp(-1.9*length(p));
    vec3 bark=vec3(.013,.023,.032)+seatLit*vec3(.19,.083,.033)*
              smoothstep(-.06,.09,seat.y)*(.25+.75*knots);
    scene=mix(scene,bark,mask(seatD,.017));
    vec2 end=(seat-head)/vec2(.045,.079);
    float endLight=(.62+.37*noise(end*4.))*(.84+.12*sin(21.*length(end)));
    scene=mix(scene,(vec3(.048,.039,.037)+seatLit*vec3(.18,.087,.031))*endLight,
              mask(length(end)-1.,.18));
    color=vec4(store(scene,gl_FragCoord.xy),1.);
}
