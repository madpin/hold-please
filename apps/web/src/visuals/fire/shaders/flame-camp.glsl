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
        float base=y+.13*(eddy-.5)+.10*sin(f.x*9.+phase);
        float ignition=smoothstep(-.19,.18,base)*(1.-smoothstep(.59,1.35,y+.18*(eddy-.5)));
        float thickness=0.;
        float warmth=0.;
        for(int j=0;j<4;j++) {
            if(!full && j==2) break;
            float z=(float(j)+.5)*(full?.50:1.)-1.;
            float bend=roll*1.53+z*(.51+.65*eddy)+(curl-.5)*.81;
            float section=offset+.20+bend;
            float core=exp(-1.59*section*section-.96*z*z);
            float turbulence=noise(samplePoint*vec2(1.7,1.32)+vec2(5.5*z+phase,2.4*z));
            float pocket=smoothstep(.22,.74,turbulence+.26*curl);
            float rho=core*(.14+.62*pocket+.29*eddy);
            thickness+=rho;
            warmth+=rho*clamp(.24+.43*core+.28*pocket-.32*y,0.,1.);
        }
        float column=ignition*thickness*(full?.43:.86);
        float hot=warmth/max(thickness,.001);
        vec3 light=mix(vec3(.85,.093,.017),vec3(2.40,.61,.094),smoothstep(.16,.66,hot));
        light=mix(light,vec3(3.62,1.8,.53),smoothstep(.51,.91,hot));
        emission+=light*column;
        depth+=column;
    }
    float foot=smoothstep(.005,.135,h);
    float separation=grain(vec2(x*7.7,h*3.9-t*3.1)+seed*.16);
    float broken=smoothstep(.21,.60,separation+(.37-.48*h));
    float coverage=(1.-exp(-depth*1.51))*(.34+.66*broken)*smoothstep(.008,.20,burn);
    vec3 c=emission/max(depth,.001)*mix(vec3(.51,.32,.38),vec3(1),foot);
    float veil=mix(.59,1.05,smoothstep(.22,.66,curl+.11*sin(x*12.+curl*5.)));
    return surface(c*veil*(.40+.41*flicker+.23*glow),coverage);
}

vec4 plume(vec2 p, float narrow) {
    if(p.y<0. || p.y>1.22 || abs(p.x)>.69 || burn<=.008 || smoke<=.001) return vec4(0);
    float t=time*(.47+.22*draft);
    float shift=grain(vec2(p.y*2.9-t*.7,seed*.11))-.5;
    float x=p.x-p.y*(.14+.50*gust)-shift*(.08+.5*p.y);
    float width=narrow+p.y*.23;
    vec2 q=vec2(x*5.2,p.y*5.1-t*3.)+seed*.12;
    float n=grain(q+vec2(2.5*shift,shift*2.));
    float inner=exp(-1.7*sq(x/max(.012,width*(.58+.91*n))));
    float outer=exp(-1.39*sq((x+width*.50*(n-.37))/(max(.012,width)*1.46)));
    float density=inner*smoothstep(.19,.81,n);
    if(full) {
        float roll=grain(q*.76+vec2(17.2,-time*.33));
        density=.83*density+.27*outer*smoothstep(.28,.83,roll);
    }
    float opacity=(1.-exp(-density*1.36))*smoothstep(0.,style==3?.068:.17,p.y)*mask(p.y-.91,.29);
    opacity*=min(.72,smoke*(style==3?1.64:.89))*smoothstep(.008,.30,burn);
    float lit=exp(-3.2*p.y)*lightPower();
    vec3 fog=vec3(.11,.148,.192)+lit*vec3(.63,.39,.21)+vec3(.055,.058,.061)*n;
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
    vec3 mineral=mix(vec3(.118,.151,.174),vec3(.238,.149,.106),n);
    mineral=mix(mineral,vec3(.195,.204,.144),.73*hash(vec2(k,74.)));
    mineral*=.68+.54*hash(vec2(k,39.));
    mineral=mix(mineral,vec3(.29,.26,.204),smoothstep(.72,.96,hash(vec2(k,41.))));
    mineral*= (.13+1.18*face+.33*layers+.16*small)*(1.-.59*soot);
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
        base=over(base,surface(vec3(.012,.009,.009),.79*exp(-dot(footprint,footprint)*1.34)));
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
    float logFade=1.-smoothstep(.55,.98,leaves);
    if(logFade>.001) {
        vec4 before=c;
        c=laidLog(c,p,vec2(-.247,-.058),vec2(-.032,.164),.039,6.,light*1.4);
        c=laidLog(c,p,vec2(.188,-.062),vec2(.028,.114),.046,11.,light*1.5);
        c=laidLog(c,p,vec2(.035,-.086),vec2(-.052,.077),.033,16.,light*1.2);
        c=mix(before,c,logFade);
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
    vec2 left=vec2(-.267,-.151), right=vec2(.258,-.144), middle=vec2(-.027,-.17);
    vec2 leftJoint=vec2(-.201,.001), rightJoint=vec2(.199,.003), centerJoint=vec2(.01,-.015);
    float leg=min(line(p,left,leftJoint),line(p,right,rightJoint));
    leg=min(leg,line(p,middle,centerJoint));
    vec4 c=vec4(0);
    for(int i=0;i<11;i++) {
        float k=float(i);
        float a=(k+.5)*.285;
        float n=hash(vec2(k,seed));
        vec2 center=vec2(cos(a)*.459,.043+sin(a)*.046);
        c=over(c,stone(p,center,vec2(.042+.018*n,.021+.013*n),k+31.));
    }
    float contact=exp(-dot((p-left)*vec2(34.,74.),(p-left)*vec2(34.,74.)));
    contact=max(contact,exp(-dot((p-right)*vec2(34.,74.),(p-right)*vec2(34.,74.))));
    contact=max(contact,exp(-dot((p-middle)*vec2(34.,74.),(p-middle)*vec2(34.,74.))));
    c=over(c,surface(vec3(.010,.008,.007),.77*contact));
    vec3 iron=vec3(.029,.032,.037)+light*vec3(.12,.059,.022)*exp(-leg*97.)*
              smoothstep(-.163,-.032,p.y);
    c=over(c,surface(iron,mask(leg-.014,.0021)));

    vec2 cup=p-vec2(0.,.104);
    float outer=ellipse(p-vec2(0,.084),vec2(.352,.176));
    float rim=ellipse(cup,vec2(.352,.097));
    float opening=ellipse(cup,vec2(.336,.084));
    float flare=grain(vec2(p.x*11.+lightOffset.x*63.,p.y*23.+time*.42));
    float brushed=grain(p*vec2(17.,174.));
    float patina=grain(p*vec2(31.,41.));
    float cupDepth=exp(-sq((cup.y-.035-.055*sq(cup.x*2.8))*18.));
    vec3 inner=vec3(.035,.035,.038)*(1.+.45*brushed)+
        light*vec3(.93,.31,.071)*cupDepth*(.52+.58*flare);
    inner*=.56+.44*smoothstep(-.084,.078,cup.y);
    c=over(c,surface(inner,mask(rim-.006,.0028)));

    vec2 grate=p-vec2(0,.068);
    float grateMask=mask(ellipse(grate,vec2(.285,.048)),.002);
    c=over(c,coals(p-vec2(.002,.057),vec2(.259,.045)));
    float bars=abs(fract(grate.x*27.+grate.y*6.)-.5);
    float rails=abs(fract(grate.y*36.+.45)-.5);
    float metal=mask(min(bars,rails)-.117,.044)*grateMask;
    vec3 grateTint=vec3(.037,.042,.047)+light*vec3(.47,.205,.065)*(.40+.60*flare);
    c=over(c,surface(grateTint,metal));
    c=laidLog(c,p,vec2(-.237,.081),vec2(.150,.115),.036,4.,light*1.4);
    c=laidLog(c,p,vec2(.202,.063),vec2(-.113,.126),.031,2.,light*1.53);
    vec4 fire=tongues(p-vec2(.003,.084),vec2(.273,(.152+.13*size)*(.62+.53*flameScale)));
    c=over(c,fire*smoothstep(.039,.112,p.y+.024*grain(p*vec2(40.,18.))));

    float face=mask(outer,.0027)*mask(cup.y,.002)*(1.-mask(opening-.004,.002));
    vec2 normal=(p-vec2(0.,.084))/vec2(.352,.176);
    float roll=sqrt(max(0.,1.-dot(normal,normal)));
    float reflectedY=-.047+.066*normal.x*normal.x;
    float streak=exp(-abs(p.y-reflectedY)*27.);
    float oxide=smoothstep(.017,.077,p.y-.042*normal.x*normal.x);
    vec3 steel=mix(vec3(.057,.066,.080),vec3(.022,.023,.027),oxide)*
        (.46+.62*brushed+.52*roll);
    steel+=light*vec3(.82,.31,.088)*streak*(.32+.41*flare+.30*patina)*roll;
    steel+=vec3(.082,.097,.117)*exp(-abs(outer+.009)*155.)*(.46+.47*patina);
    c=over(c,surface(steel,face));
    float rimFront=mask(abs(rim)-.0047,.0023)*mask(cup.y,.021);
    float rimBack=mask(abs(rim)-.0024,.0020)*smoothstep(.0,.062,cup.y);
    vec3 lip=vec3(.113,.122,.136)*(.72+.62*brushed)+
        light*vec3(1.12,.51,.188)*(.40+.60*flare);
    c=over(c,surface(lip,max(rimFront,rimBack*(1.-fire.a))));
    for(int i=0;i<10;i++) {
        float k=float(i);
        float a=(k+.5)*.314;
        float n=hash(vec2(k+28.,seed));
        vec2 center=vec2(cos(a)*.456,-.020-sin(a)*.119);
        vec2 contact=(p-center+vec2(0,.020))*vec2(18.,58.);
        c=over(c,surface(vec3(.014,.013,.012),.52*exp(-dot(contact,contact))));
        c=over(c,stone(p,center,vec2(.047+.016*n,.025+.016*n),k+14.));
    }
    return over(c,plume(p-vec2(.032,.16),.095)*.66);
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
    vec2 source=q-vec2(-.035,-.032)-lightOffset*aspect*.84;
    float distance=length(source*vec2(1.07,1.24));
    float wrap=clamp(1.02-abs(source.x+.03)*3.61,0.,1.);
    float hotRim=exp(-abs(opening-.042)*11.);
    float thrown=light*exp(-distance*4.85)*wrap*(.68+hotRim*.89);
    float bounce=exp(-abs(p.y-.010)*30.)*exp(-sq((p.x+.035)*5.7))*light*.44;
    float turned=clamp(curve*.86+.16*sign(-p.x),0.,1.);
    float edgeLight=exp(-abs(solid+.005)*166.)*(.025+.055*light)*(1.-.49*curve);
    float specular=exp(-abs(opening-.095)*19.)*
                   exp(-sq((p.x+.097)*14.))*smoothstep(-.081,.002,q.y);
    vec3 kiln=mix(vec3(.075,.030,.023),vec3(.224,.077,.037),smoothstep(.26,.73,glaze));
    vec3 earth=kiln*(.32+.64*turned+.44*clay+.10*bands)*(1.-.81*min(.92,soot));
    earth+=vec3(.96,.338,.123)*(thrown+bounce)*(.52+.70*clay)*(1.-.59*soot);
    earth+=light*vec3(.78,.45,.211)*specular+edgeLight*vec3(.89,.55,.39);
    float trim=max(exp(-abs(p.y-.591)*210.),exp(-abs(p.y-.028)*240.));
    earth*=.77+.32*smoothstep(0.,.024,p.y)+trim*.31;
    vec2 footprint=(p-vec2(.012,-.015))*vec2(4.9,49.);
    vec4 c=surface(vec3(.015,.010,.008),.76*exp(-dot(footprint,footprint)*1.5));
    c=over(c,surface(earth,mask(solid,.0029)));
    float mouth=mask(opening,.026);
    vec3 inner=vec3(.028,.014,.013)+light*vec3(.20,.059,.015)*(1.-smoothstep(-.105,.06,q.y));
    inner+=vec3(.33,.077,.018)*light*exp(-abs(opening+.13)*8.)*(.46+.47*clay);
    c=over(c,surface(inner,mouth));
    vec4 fire=coals(p-vec2(-.016,.098),vec2(.105,.022));
    fire=over(fire,tongues(p-vec2(-.011,.092),vec2(.112,.173*(.65+.37*flameScale))));
    fire=laidLog(fire,p,vec2(-.081,.079),vec2(.069,.095),.019,8.,light*1.5);
    c=over(c,fire*mouth);
    float top=mask(ellipse(p-vec2(0,.635),vec2(.071,.011)),.003);
    c=over(c,surface(vec3(.026,.023,.024)+vec3(.057,.025,.013)*light,top));
    return over(c,plume(p-vec2(0,.636),.050));
}

void main() {
    vec2 p=localPoint(uv);
    if(abs(p.x)>.83 || p.y<-.203 || p.y>(style==3?1.86:1.62)) { color=vec4(0); return; }
    vec4 c=style==3 ? chiminea(p) : style==2 ? pit(p) : camp(p);
    color=vec4(c.rgb*.25,c.a);
}
