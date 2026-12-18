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
        float dx=(x-id-.06-.88*n)/density;
        float foot=-.051+.095*noise(vec2(id*.21,depth));
        float tall=hash(vec2(id,depth+9.));
        float terrain=grain(vec2(q.x*.64,depth*8.));
        float height=mix(.088,.46,tall*tall)*mix(.52,1.52,depth)*(.76+.56*terrain);
        float y=(q.y-foot)/height;
        if(y>1.045 || y<-.22 || abs(dx)>.20 || n<.11) continue;
        float sway=sin(time*.99+id)*(gust*.016+.003)*y*y;
        float trunkWidth=(.005+.012*n)*min(1.,8.5/density)*mix(1.,.16,clamp(y,0.,1.));
        float crooked=dx-sway-((n-.5)*y*.092+.012*sin(y*5.+id)*y)*min(1.,8.5/density);
        float tips=noise(vec2(y*29.,id*2.7));
        float needles=noise(vec2(y*77.,id*3.1));
        float tier=fract((5.5+3.1*n)*y+.22*sign(crooked)+n*.7);
        float branch=(.020+.093*n)*(1.-pow(max(0.,y),.68))*min(1.,8.5/density);
        float width=branch*(.40+.40*tips+.41*needles+.47*(1.-tier)*(1.-tier));
        float sideBias=1.+(.40*n-.19)*sign(crooked);
        float fringe=(abs(crooked+branch*.23*(tips-.5))-width*sideBias);
        float crown=mask(fringe,.0045/depth)*smoothstep(.01,.37,y)*mask(y-.99,.035);
        float branchReach=min(1.,7.8/density);
        vec2 stem=vec2(crooked,y*height);
        float fork=line(stem,vec2(0,.15*height),vec2((n-.5)*.136*branchReach,.58*height));
        float twig=line(stem,vec2(0,.23*height),vec2((.46-n)*.149*branchReach,.49*height));
        float trunk=max(mask(abs(crooked)-trunkWidth,.0038)*mask(y-.88,.03)*
                        smoothstep(-.19,-.038,y),mask(min(fork,twig)-trunkWidth*.28,.004));
        float canopy=crown;
        float tree=max(canopy,trunk);
        float flameCone=exp(-2.7*abs(p.x+.10)-5.6*max(0.,p.y))*
                        exp(-4.4*sq(p.y-.20));
        float light=lightPower()*flameCone*smoothstep(.65,1.1,depth);
        float bark=trunk>.05 ? noise(vec2(crooked*1120.,y*16.)) : .42;
        vec3 surface=mix(vec3(.063,.106,.157),vec3(.014,.027,.039),smoothstep(.50,1.1,depth));
        float foliage=clamp(1.-abs(crooked)/max(.004,width),0.,1.);
        float needlesShade=grain(vec2(crooked*87.+id,y*24.));
        float gradient=.54+.33*foliage+.31*tips+.32*needlesShade+.16*tier;
        surface*=gradient*(.77+.39*n);
        surface+=vec3(.014,.028,.048)*smoothstep(.10,.86,y)*(1.-foliage*.65);
        surface+=light*vec3(.19,.084,.031)*(.48+.62*bark)*
                 (.65+.35*sign((-.1-p.x)*crooked))*mix(.39,1.,trunk);
        float veil=(1.-smoothstep(.54,1.18,depth))*(1.-smoothstep(.04,.31,q.y));
        surface=mix(surface,vec3(.092,.139,.191),veil*.40);
        base=mix(base,surface,tree*(.88+.095*depth));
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
    float light=lightPower()*exp(-1.07*length(p*vec2(.68,1.)))*
                (.57+.43*exp(-abs(q.x-.145)*5.));
    float fabric=grain(q*vec2(80.,37.));
    float sag=clamp((backRoof-q.y)/.22,0.,1.);
    float fabricWave=(q.x-.91*q.y+.02*sag*sag)*61.+grain(q*12.)*2.7;
    float fold=sin(fabricWave)+.39*sin(fabricWave*2.3+2.6*sag);
    float ridge=exp(-abs(fold-.70)*6.2);
    float valley=smoothstep(.49,1.19,-fold);
    float creaseStrength=smoothstep(.015,.39,sag);
    float hem=exp(-min(abs(q.y-.01),abs(q.y-backRoof))*255.);
    float sideSeam=exp(-abs(q.x+.052+.19*q.y+.020*sag*sag)*180.);
    float stitch=.53+.47*sin(q.y*2780.);
    vec3 canvas=vec3(.036,.054,.054)+vec3(.79,.355,.108)*light;
    canvas*=.73+.24*fabric+.24*ridge*creaseStrength-.24*valley*creaseStrength;
    float shadow=exp(-abs(q.y-.005)*30.);
    canvas*=1.-.44*shadow;
    canvas+=vec3(.22,.136,.064)*light*(hem*.48+sideSeam*stitch*.71+seam*.83);
    base=mix(base,canvas,side);
    float door=line(q,vec2(-.148,.020),vec2(-.153,.122))-
                      .067*(1.-clamp(q.y/.16,0.,1.));
    float entry=mask(door,.004);
    float zip=exp(-abs(door-.005)*253.)*smoothstep(.009,.026,q.y);
    float pleat=exp(-abs(sin((q.x+.71*q.y)*67.+q.y*q.y*31.))*5.);
    vec3 dimCloth=vec3(.035,.048,.048)+vec3(.19,.084,.026)*light;
    dimCloth*=.57+.38*fabric+.33*pleat+.34*seam;
    dimCloth+=light*vec3(.11,.071,.042)*zip*stitch;
    base=mix(base,dimCloth*(1.-.90*entry),triangle);
    float rope=min(line(q,a+vec2(.006,.021),a-vec2(.095,.023)),line(q,c+vec2(0,.026),c+vec2(.102,-.019)));
    return mix(base,vec3(.24,.17,.10)*(.29+light),mask(rope-.0009,.002)*.68);
}

vec3 slabs(vec2 soil, out float relief) {
    vec2 grid=soil*vec2(5.6,6.6);
    grid+=vec2(noise(grid*.74),noise(grid*.69+18.))*.33;
    vec2 row=floor(grid);
    float first=9., next=9.;
    vec2 key=vec2(0), toward=vec2(0);
    for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++) {
        vec2 id=row+vec2(i,j);
        vec2 offset=vec2(hash(id+44.4),hash(id+81.));
        vec2 here=id+.11+.78*offset-grid;
        float d=dot(here,here);
        if(d<first) {next=first;first=d;key=id;toward=here;}
        else next=min(next,d);
    }
    float d=(next-first)*.67;
    float bevel=smoothstep(.018,.056,d);
    float lip=exp(-abs(d-.078)*25.)*smoothstep(-.03,.22,toward.y);
    float stone=hash(key+seed);
    relief=.31+.69*bevel+.33*lip;
    vec3 slate=mix(vec3(.046,.060,.084),vec3(.181,.133,.089),stone);
    slate=mix(slate,vec3(.093,.112,.103),.48*hash(key+291.));
    float mineral=grain(grid*vec2(4.6,6.3)+stone*84.);
    float grainEdge=smoothstep(.44,.76,mineral);
    return slate*(.59+.69*mineral+.36*grainEdge)*(.83+.25*hash(key+71.));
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
    float directional=style==3 ? .36+.64*smoothstep(.09,.82,dot(normalize(from+vec2(.0001)),vec2(-.24,-.97))) : 1.;
    float reach=style==2?2.16:(style==3?1.49:1.);
    float pool=power*directional*reach/(1.+3.6*dot(from*vec2(.8,1.21),from*vec2(.8,1.21)));
    pool*=exp(-.59*length(from))*smoothstep(-.015,.13,down);
    vec2 footprint=p-vec2(.006,style==2?-.134:style==1?-.038:-.021);
    vec2 footprintSize=style==3?vec2(4.4,28.):vec2(2.9,11.3);
    float contact=exp(-1.73*dot(footprint*footprintSize,footprint*footprintSize));
    if(style==3) {
        float bounce=exp(-dot((p-vec2(-.03,-.138))*vec2(3.12,6.8),(p-vec2(-.03,-.138))*vec2(3.12,6.8)));
        pool+=power*.43*bounce;
    }
    float shadow=0.;
    for(int i=0;i<5;i++) {
        float n=hash(vec2(float(i),seed));
        vec2 root=vec2((float(i)-2.)*.128,-.035-.11*n);
        if(style==2) root=vec2((float(i)-2.)*.124,-.141-.025*n);
        if(style==3) root=vec2((float(i)-2.)*.069,-.027-.025*n);
        vec2 ray=normalize(root+vec2(lightOffset.x*aspect.x*4.,-.08));
        vec2 r=from-root;
        float t=dot(r,ray);
        float w=abs(r.x*ray.y-r.y*ray.x);
        shadow=max(shadow,exp(-sq(w/(.019+.082*max(0.,t))))*
                   smoothstep(-.021,.038,t)*exp(-max(0.,t)*1.17)*(.62+n*.27));
    }
    vec3 albedo=mix(vec3(.041,.045,.051),vec3(.095,.080,.063),banks)*(1.-.53*tufts);
    float relief=.61+.58*fine+.42*grit;
    if(style>=2) {
        float joints;
        albedo=slabs(soil,joints);
        float grainShade=.61+.83*clamp(length(albedo)*2.12,0.,1.);
        relief*=joints*grainShade;
    }
    vec3 groundColor=albedo*relief*(.72-.45*contact)+
        vec3(.91,.374,.121)*pool*relief*(1.-.83*shadow)*(1.-.95*contact);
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
    scene=treeLine(scene,q+vec2(0,-.013),16.,.53,p);
    if(full) scene=treeLine(scene,q+vec2(.154,.013),10.,.79,p);
    scene=treeLine(scene,q+vec2(.06,.040),6.4,1.16,p);
    scene=ground(scene,q,p,horizon);
    if(style==1 || style==0) {
        vec2 tentPoint=q-vec2(aspect.x>aspect.y?-.43:-.23,-.032);
        vec2 shadow=tentPoint+vec2(.046,.016);
        float foot=exp(-sq(shadow.x*3.25)-sq((shadow.y-shadow.x*.11)*28.))*
                   (1.-.25*smoothstep(-.22,.31,shadow.x));
        scene*=1.-.67*foot;
        scene=tent(scene,tentPoint,p);
    }
    float mist=exp(-sq((uv.y-horizon+.028)*13.))*
               grain(vec2(q.x*3.2-time*(.06+.06*gust),q.y*25.))*
               (.15+.19*noise(vec2(q.x*3.,21.)));
    scene=mix(scene,vec3(.132,.167,.189),mist);
    // A sawn end and raking light identify the near seat.
    if(style<=1) {
        vec2 seat=q-vec2(aspect.x>aspect.y ? -.54 : -.218,-.292);
        vec2 head=vec2(.225,.030), tail=vec2(-.204,-.018);
        float supportA=line(seat,vec2(-.134,-.036),vec2(-.147,-.103));
        float supportB=line(seat,vec2(.147,.005),vec2(.171,-.080));
        float seatShade=exp(-abs(seat.y+.089)*41.)*
                         mask(abs(seat.x+.013)-.262,.055);
        scene*=1.-.76*seatShade;
        float lit=lightPower()*exp(-.71*length(p));
        float legs=mask(min(supportA,supportB)-.028,.004);
        vec3 maple=vec3(.033,.026,.022)+lit*vec3(.21,.086,.029)*(.43+.57*grain(seat*77.));
        scene=mix(scene,maple,legs);
        vec4 logSeat=timber(seat,head,tail,.063,29.,lit*.64,false);
        float rim=line(seat,head+vec2(.012,.049),tail+vec2(0,.054));
        logSeat.rgb+=vec3(.65,.27,.078)*lit*exp(-rim*78.)*logSeat.a;
        scene=over(scene,logSeat);
    }
    color=vec4(store(scene,gl_FragCoord.xy),1.);
}
