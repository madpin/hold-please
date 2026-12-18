#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
/* geometry */

vec4 surface(vec3 c, float a) { return vec4(c*a,a); }

vec4 tongues(vec2 p, vec2 extent) {
    vec2 f=p/extent;
    if(f.y<-.22 || f.y>1.49 || abs(f.x)>2.0 || burn<=.008) return vec4(0);
    float h=max(0.,f.y);
    float t=time*(1.34+.63*burn);
    vec2 samplePoint=vec2(f.x*2.7,h*3.35-t*2.4)+vec2(seed*.145,7.);
    float lift=grain(samplePoint*.66);
    float curl=grain(samplePoint+vec2(lift*2.6,-lift*1.6));
    float lean=(.16+.38*gust+.50*(lift-.52))*h;
    float x=f.x-lean;
    vec3 emission=vec3(0);
    float depth=0.;
    for(int i=0;i<5;i++) {
        if(!full && i==3) break;
        float k=float(i)*(full?1.:2.);
        float phase=seed*.052+7.13*k;
        float growth=noise(vec2(phase,t*.77+k*.48));
        float tall=(.49+.66*growth)*(.82+.21*sin(phase));
        float y=(f.y+.035*sin(phase))/tall;
        if(y>1.34) continue;
        float roll=noise(samplePoint*vec2(.72,1.05)+phase)-.5;
        float root=(k-2.)*.312+.086*cos(phase);
        float drift=(roll*.78+(curl-.5)*.54)*(.36+h);
        float center=root*(1.-.39*h)+drift+.11*sin(phase+2.7*y-t*.76)*h;
        float taper=mix(.48,.072,smoothstep(.025,1.19,y));
        taper*=.67+.55*growth+.32*roll;
        float offset=(x-center)/max(.02,taper);
        float eddy=noise(samplePoint*vec2(2.4,1.43)+vec2(roll*3.,phase));
        float shell=1.-abs(offset+.36*(eddy-.5));
        float base=y+.13*(eddy-.5)+.10*sin(f.x*9.+phase);
        float ignition=smoothstep(-.19,.18,base)*mask(y-1.08,.245);
        float ribbon=offset+.20+roll*1.49+(curl-.5)*.78;
        float core=exp(-1.9*ribbon*ribbon);
        float back=exp(-1.73*sq(offset-.46+(eddy-.5)*1.06));
        float edges=exp(-1.88*sq(offset+.08));
        float torn=smoothstep(.27,.73,.23+roll*.68+curl*.37+eddy*.41);
        // Integrate a hot fold, a cooler back surface, and the translucent envelope.
        float column=ignition*(.32*edges+.43*back+.65*core)*(.29+.79*torn);
        float hot=clamp(.19+.55*core+.28*torn+.20*shell-.38*y,0.,1.);
        vec3 light=mix(vec3(1.08,.145,.030),vec3(2.59,.78,.126),smoothstep(.17,.62,hot));
        light=mix(light,vec3(3.55,1.78,.65),smoothstep(.57,1.,hot));
        emission+=light*column;
        depth+=column;
    }
    float foot=smoothstep(.005,.135,h);
    float separation=grain(vec2(x*7.7,h*3.9-t*3.1)+seed*.16);
    float broken=smoothstep(.21,.60,separation+(.37-.48*h));
    float coverage=(1.-exp(-depth*1.31))*(.27+.73*broken)*smoothstep(.008,.20,burn);
    vec3 c=emission/max(depth,.001)*mix(vec3(.51,.32,.38),vec3(1),foot);
    float veil=mix(.59,1.05,smoothstep(.22,.66,curl+.11*sin(x*12.+curl*5.)));
    return surface(c*veil*(.38+.35*flicker+.18*glow),coverage);
}

vec4 plume(vec2 p, float narrow) {
    if(p.y<0. || p.y>1.22 || abs(p.x)>.69 || burn<=.008 || smoke<=.001) return vec4(0);
    float t=time*(.47+.22*draft);
    float shift=grain(vec2(p.y*2.9-t*.7,seed*.11))-.5;
    float x=p.x-p.y*(.14+.50*gust)-shift*(.08+.5*p.y);
    float width=narrow+p.y*.23;
    vec2 q=vec2(x*5.2,p.y*5.1-t*3.)+seed*.12;
    float n=grain(q+vec2(3.2*shift,shift*2.));
    if(full) n=.78*n+.22*noise(q*5.1+4.*n);
    float column=exp(-1.6*sq(x/max(.012,width*(.61+1.00*n))));
    float opacity=column*smoothstep(.17,.72,n)*smoothstep(0.,style==3?.068:.17,p.y)*mask(p.y-.91,.31);
    opacity*=min(.72,smoke*(style==3?1.64:.89))*smoothstep(.008,.30,burn);
    float lit=exp(-3.2*p.y)*lightPower();
    vec3 fog=vec3(.16,.205,.251)+lit*vec3(.72,.46,.25);
    return surface(fog,opacity);
}

vec4 stone(vec2 p, vec2 center, vec2 r, float k) {
    vec2 q=(p-center)/r;
    float n=hash(vec2(k,seed));
    float turn=(n-.5)*.86;
    q=mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*q;
    if(length(q)>1.23) return vec4(0);
    float small=grain(p*vec2(101.,108.)+vec2(k*2.1,seed));
    float layers=grain(q*vec2(2.1,6.7)+k);
    float a=atan(q.y,q.x);
    float shape=length(q)-.9+.093*sin(a*3.+k)+.054*sin(a*7.+seed);
    float d=shape+.13*(small-.47)+.17*(layers-.49);
    vec2 toward=normalize(vec2(-center.x*.80,.13-center.y)+vec2(.001));
    float facing=dot(q,toward);
    float face=smoothstep(-.62,.76,facing+.30*(layers-.5));
    float rim=exp(-abs(d+.06)*23.)*smoothstep(.19,.84,facing);
    float soot=smoothstep(.36,.79,face*.33+grain(q*vec2(2.3,3.8)+k)*.64);
    vec3 mineral=mix(vec3(.112,.13,.145),vec3(.205,.153,.116),n);
    mineral=mix(mineral,vec3(.29,.26,.204),smoothstep(.72,.96,hash(vec2(k,41.))));
    mineral*= (.27+.89*face+.27*layers+.23*small)*(1.-.63*soot);
    float glint=pow(max(0.,small),4.)*.83;
    float warm=lightPower()*(.09+.78*face+.71*rim+glint)*(1.-.53*soot);
    return surface(mineral+warm*vec3(.76,.33,.109),mask(d,.044));
}

vec4 ring(vec4 base, vec2 p, bool front) {
    for(int i=0;i<8;i++) {
        float k=float(i)+float(front)*9.;
        float n=hash(vec2(k,seed));
        float a=(float(i)+.19+.65*n)*.404;
        vec2 center=vec2(cos(a)*.333,sin(a)*(front?-.11:.069))+
                    vec2(.020*(n-.5),-.014+.017*n);
        vec2 extent=vec2(.047+.039*n,.031+.028*hash(vec2(k,13.)));
        vec2 footprint=(p-center+vec2(0,.026))/(extent*vec2(1.16,.52));
        base=over(base,surface(vec3(.019,.014,.013),.55*exp(-dot(footprint,footprint)*1.6)));
        base=over(base,stone(p,center,extent,k));
    }
    return base;
}

vec4 coals(vec2 p, vec2 extent) {
    float a=mask(ellipse(p,extent),.008);
    if(a<=.0) return vec4(0);
    vec2 q=p*vec2(133.,167.);
    float n=grain(q*.56+seed);
    float cracks=pow(max(0.,1.-abs(sin(q.x+.34*q.y+9.*n))),7.);
    float flare=smoothstep(.46,.79,n+noise(q*.16+time*.69)*.27);
    vec3 c=vec3(.061,.039,.037)+vec3(2.7,.34,.031)*
        (flare*.52+cracks*.41)*lightPower()*smoothstep(.0,.31,heat);
    c+=vec3(.16,.12,.099)*smoothstep(.59,.82,n);
    return surface(c,a);
}

vec4 laidLog(vec4 base, vec2 p, vec2 a, vec2 b, float radius, float id, float power) {
    vec2 fall=vec2(.012,-.018);
    float distance=line(p,a+fall,b+fall)/radius;
    float shadow=exp(-2.2*distance*distance)*.64;
    base.rgb*=1.-shadow;
    return over(base,timber(p,a,b,radius,id,power,true));
}

vec4 camp(vec2 p) {
    vec4 c=ring(vec4(0),p,false);
    c=over(c,coals(p,vec2(.303,.073)));
    float light=lightPower();
    c=laidLog(c,p,vec2(.266,-.045),vec2(-.083,.207),.045,9.,light*.91);
    c=laidLog(c,p,vec2(-.235,-.029),vec2(.069,.231),.044,3.,light*.83);
    c=laidLog(c,p,vec2(.112,.007),vec2(.017,.244),.034,5.,light*.99);
    float headroom=(1.-origin.y)*aspect.y/zoom;
    float h=min((.34+.48*size)*(.54+.34*flameScale),headroom*.83);
    float leaves=smoothstep(.47,.83,moisture);
    h*=1.-.40*leaves;
    c=over(c,tongues(p-vec2(-.009,.022),vec2(.244+.026*size,h)));
    if(leaves<.98) {
        c=laidLog(c,p,vec2(-.247,-.058),vec2(-.032,.164),.039,6.,light*1.4);
        c=laidLog(c,p,vec2(.188,-.062),vec2(.028,.114),.046,11.,light*1.5);
        c=laidLog(c,p,vec2(.035,-.086),vec2(-.052,.077),.033,16.,light*1.2);
    }
    if(leaves>.01) {
        vec2 mound=p-vec2(-.012,.013);
        vec4 leafBed=coals(mound,vec2(.259,.094));
        vec2 scatter=mound*vec2(105.,131.);
        vec2 cell=floor(scatter);
        float n=hash(cell+seed);
        vec2 v=fract(scatter)-.5;
        float a=n*6.28;
        v=mat2(cos(a),sin(a),-sin(a),cos(a))*v;
        float leaf=ellipse(v,vec2(.47,.23))+.09*sin(v.x*8.);
        float vein=exp(-abs(v.y)*24.)*.2;
        vec3 curled=mix(vec3(.091,.054,.029),vec3(.38,.178,.063),n)*
                    (.46+.63*smoothstep(-.25,.25,v.y)+vein)*(.53+.81*light);
        leafBed=over(leafBed,surface(curled,mask(leaf,.045)*leafBed.a*.96));
        c=over(c,leafBed*leaves);
    }
    c=ring(c,p,true);
    return over(c,plume(p-vec2(.027,h*.33),.069+.049*leaves)*1.23);
}

vec4 pit(vec2 p) {
    float light=lightPower();
    float leg=min(line(p,vec2(-.218,-.004),vec2(-.246,-.115)),
                  line(p,vec2(.206,-.004),vec2(.218,-.115)));
    leg=min(leg,line(p,vec2(-.009,-.043),vec2(-.003,-.128)));
    vec4 c=vec4(0);
    for(int i=0;i<11;i++) {
        float k=float(i);
        float a=(k+.5)*.285;
        float n=hash(vec2(k,seed));
        vec2 center=vec2(cos(a)*.459,.043+sin(a)*.046);
        c=over(c,stone(p,center,vec2(.042+.018*n,.021+.013*n),k+31.));
    }
    c=over(c,surface(vec3(.04,.047,.052)+light*vec3(.13,.061,.025),mask(leg-.011,.003)));
    float rim=ellipse(p-vec2(0,.098),vec2(.342,.101));
    float outer=ellipse(p-vec2(0,.074),vec2(.343,.153));
    float opening=mask(rim,.003);
    c=over(c,surface(vec3(.031,.024,.024)+light*vec3(.115,.033,.011),opening));
    vec2 grate=p-vec2(0,.071);
    float bars=mask(abs(fract(grate.x*26.+grate.y*7.)-.5)-.095,.037);
    float rail=exp(-abs(grate.y+.019)*480.);
    c=over(c,surface(vec3(.11,.10,.10)+light*vec3(.38,.151,.044),opening*max(bars,rail)));
    c=over(c,coals(p-vec2(.002,.063),vec2(.266,.05))*.83);
    c=laidLog(c,p,vec2(-.245,.085),vec2(.164,.12),.036,4.,light*1.5);
    c=laidLog(c,p,vec2(.202,.063),vec2(-.12,.135),.035,2.,light*1.6);
    vec4 flame=tongues(p-vec2(.003,.086),vec2(.274,(.148+.13*size)*(.62+.53*flameScale)));
    float access=smoothstep(.041,.130,p.y+.020*grain(p*vec2(41.,17.))+p.x*p.x*.15);
    c=over(c,flame*access);
    float face=mask(outer,.003)*mask(p.y-.098,.003)*(1.-opening);
    float rimFront=exp(-abs(rim)*240.)*mask(p.y-.091,.016);
    float brushed=grain(p*vec2(16.,166.));
    float patina=grain(p*vec2(29.,41.));
    vec2 normal=(p-vec2(0.,.072))/vec2(.344,.155);
    float roll=clamp(1.-dot(normal,normal),0.,1.);
    float reflectedY=-.032+.046*normal.x*normal.x+.009*noise(vec2(p.x*12.,time*1.1));
    float streak=exp(-abs(p.y-reflectedY)*36.);
    float flare=grain(vec2(p.x*9.+lightOffset.x*63.,p.y*28.+time*.42));
    float hotBand=streak*(.32+.68*flare)*(.62+.52*brushed);
    float oxide=smoothstep(.015,.058,p.y-.042*normal.x*normal.x);
    vec3 steel=mix(vec3(.068,.082,.101),vec3(.030,.035,.041),oxide)*
        (.60+.50*brushed+.49*roll);
    steel+=light*vec3(1.69,.67,.193)*hotBand*(.55+.45*patina);
    steel+=vec3(.075,.090,.108)*exp(-abs(outer+.015)*105.)*(.60+.40*patina);
    c=over(c,surface(steel,face));
    vec3 lip=mix(vec3(.091,.105,.118),vec3(.20,.24,.28),brushed);
    lip+=light*vec3(.93,.51,.23)*(.28+.72*flare);
    c=over(c,surface(lip,rimFront));
    for(int i=0;i<6;i++) {
        float x=(float(i)-2.5)*.098;
        vec2 q=p-vec2(x,.003+.023*sq(x*3.));
        float rivet=mask(length(q)-.006,.002);
        c=over(c,surface(steel*(.63+.87*smoothstep(-.005,.004,q.y)),rivet*face));
    }
    for(int i=0;i<10;i++) {
        float k=float(i);
        float a=(k+.5)*.314;
        float n=hash(vec2(k+28.,seed));
        vec2 center=vec2(cos(a)*.456,-.020-sin(a)*.119);
        vec2 contact=(p-center+vec2(0,.020))*vec2(18.,58.);
        c=over(c,surface(vec3(.014,.013,.012),.52*exp(-dot(contact,contact))));
        c=over(c,stone(p,center,vec2(.047+.016*n,.025+.016*n),k+14.));
    }
    return over(c,plume(p-vec2(.02,.17),.10)*.54);
}

vec4 chiminea(vec2 p) {
    float light=lightPower();
    float body=ellipse(p-vec2(0,.193),vec2(.232,.211));
    float base=box(p-vec2(0,.012),vec2(.193,.024),.014);
    float throatWidth=mix(.144,.070,smoothstep(.30,.54,p.y));
    float throat=max(abs(p.x)-throatWidth,max(.27-p.y,p.y-.623));
    float lip=box(p-vec2(0,.611),vec2(.092,.022),.009);
    float lid=ellipse(p-vec2(0,.631),vec2(.095,.021));
    float solid=min(min(min(body,base),throat),min(lip,lid));
    vec2 q=p-vec2(-.021,.164);
    float opening=max(length(vec2(q.x/.134,max(q.y,-q.y*.45)/.131))-1.,-(q.y+.082)*10.);
    float clay=grain(p*104.+seed)+.13*noise(p*436.);
    float glaze=grain(p*vec2(24.,12.)+18.);
    float soot=exp(-2.2*length((p-vec2(-.021,.305))*vec2(7.7,4.1)))*
               (.46+.74*grain(p*vec2(38.,22.)+seed));
    soot+=.41*exp(-abs(p.y-.617)*74.)*(.46+.64*clay);
    float bands=.5+.5*sin(p.y*331.+p.x*p.x*97.+.8*noise(p*31.));
    float curve=1.-clamp(abs(p.x)/max(.08,throatWidth+max(0.,.21-p.y)*.49),0.,1.);
    float thrown=exp(-sq(abs(opening)*2.65))*light*.83;
    float footLight=exp(-sq((p.y-.04)*19.))*light*.44;
    float edgeLight=exp(-abs(solid+.005)*166.)*(.045+.085*light)*(1.-.49*curve);
    float specular=exp(-abs(opening-.08)*18.)*
                   exp(-sq((p.x+.087)*11.))*smoothstep(-.075,.055,q.y);
    vec3 kiln=mix(vec3(.103,.043,.033),vec3(.30,.105,.055),smoothstep(.26,.73,glaze));
    vec3 earth=kiln*(.43+.64*curve+.44*clay+.10*bands)*(1.-.83*min(.92,soot));
    earth+=vec3(.65,.232,.085)*(thrown+footLight)*(.49+.71*clay)*(1.-.64*soot);
    earth+=light*vec3(.73,.40,.188)*specular+edgeLight*vec3(.89,.55,.39);
    float trim=max(exp(-abs(p.y-.591)*210.),exp(-abs(p.y-.028)*240.));
    earth*=.77+.32*smoothstep(0.,.024,p.y)+trim*.31;
    vec4 c=surface(earth,mask(solid,.0029));
    float mouth=mask(opening,.026);
    vec3 inner=vec3(.028,.014,.013)+light*vec3(.20,.059,.015)*(1.-smoothstep(-.105,.06,q.y));
    inner+=vec3(.33,.077,.018)*light*exp(-abs(opening+.13)*8.)*(.46+.47*clay);
    c=over(c,surface(inner,mouth));
    vec4 fire=coals(p-vec2(-.016,.098),vec2(.105,.022));
    fire=over(fire,tongues(p-vec2(-.011,.092),vec2(.112,.173*(.65+.37*flameScale))));
    fire=laidLog(fire,p,vec2(-.085,.087),vec2(.07,.111),.023,8.,light*1.8);
    c=over(c,fire*mouth);
    float top=mask(ellipse(p-vec2(0,.635),vec2(.071,.011)),.003);
    c=over(c,surface(vec3(.026,.023,.024)+vec3(.057,.025,.013)*light,top));
    return over(c,plume(p-vec2(0,.636),.050));
}

void main() {
    vec2 p=localPoint(uv);
    if(abs(p.x)>.83 || p.y<-.203 || p.y>1.62) { color=vec4(0); return; }
    vec4 c=style==3 ? chiminea(p) : style==2 ? pit(p) : camp(p);
    color=vec4(c.rgb*.25,c.a);
}
