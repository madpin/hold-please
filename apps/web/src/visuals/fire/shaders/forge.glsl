vec3 coalBed(vec2 q,float pulse) {
    vec2 grid=q*vec2(69.,120.);
    grid+=.72*vec2(noise(grid*.51),noise(grid*.61+17.));
    vec4 stone=pebbleField(grid);
    float grain=grit(q);
    float height=smoothstep(.011,.29,stone.z);
    float buried=smoothstep(-.044,.02,q.y);
    float hot=fall((q-vec2(-.023,.022))*vec2(11.,31.))*(.63+.94*pulse);
    float lit=hot*(.46+.76*stone.w)*(.24+.98*fire.x);
    vec3 cracks=temperature(clamp(lit,0.,1.))*lit*(.46+.90*buried);
    vec3 normal=normalize(vec3(stone.xy*1.7,.43+.54*height));
    vec3 lightDir=normalize(vec3(-q.x*3.,.46,.63));
    float face=max(0.,dot(normal,lightDir));
    vec3 clinker=mix(vec3(.029,.023,.020),vec3(.22,.179,.149),grain*stone.w);
    clinker*=.59+face*(.69+.47*lit);
    clinker+=temperature(lit*.67)*sq(lit)*(.12+.26*face)*buried;
    float ash=smoothstep(.26,.64,length(q*vec2(2.1,9.)))*grain*stone.w;
    clinker+=vec3(.14,.12,.099)*ash*face*(.75-.32*stone.w);
    return mix(cracks,clinker,smoothstep(.009,.17,stone.z)*.97);
}
void main() {
    vec2 p=scenePoint();
    float pulse=motion.z;
    vec3 c=stoneHall(p,vec2(.008,.015),-.225);
    vec3 key=warm(p*vec2(3.0,3.8),.31)*(1.02+.8*pulse);
    float sootWash=exp(-sq((p.x+.035)/(.19+.23*max(0.,p.y))))*
        smoothstep(.06,.45,p.y)*(.63+.37*cloud(p*16.));
    c*=1.-.78*sootWash;
    float base=box(p-vec2(-.016,-.126),vec2(.275,.148));
    float baseSide=max(abs(p.x-.245)-.050,max(p.y-.009,-p.y-.289));
    c*=1.-.76*exp(-sq((p.x-.035)/.31)-sq((p.y+.276)/.049));
    c=mix(c,masonry(p,vec2(.115,.046),key*.82),cover(base,.003));
    c=mix(c,masonry(p+vec2(.05,.024),vec2(.116,.046),key*.32),cover(baseSide,.003));
    vec2 hearth=p-vec2(-.008,.009);
    vec2 pitFace=vec2(hearth.x+.32*hearth.y,hearth.y);
    float rimWidth=.245+.41*pitFace.y;
    float basin=max(abs(pitFace.x)-rimWidth,max(pitFace.y-.068,-pitFace.y-.058));
    float inner=max(abs(pitFace.x)-rimWidth+.023,max(pitFace.y-.043,-pitFace.y-.030));
    float coalRise=.023+.033*fall((pitFace-vec2(-.024,.027))*vec2(8.,13.));
    float ridge=coalRise+.022*(cloud(pitFace*vec2(27.,48.))-.46);
    float bed=max(abs(pitFace.x)-rimWidth+.033,max(pitFace.y-ridge,-pitFace.y-.047));
    vec3 rimStone=masonry(pitFace,vec2(.127,.045),key*.94);
    rimStone*=.57+.43*smoothstep(-.058,-.014,pitFace.y);
    rimStone+=key*vec3(.25,.113,.035)*edge(inner+.001,109.)*
        (.36+.64*grit(pitFace));
    c=mix(c,rimStone,cover(basin,.003));
    c=mix(c,vec3(.031,.018,.012)+key*.10*edge(inner,57.),cover(inner,.005));
    if(bed<.011){
        float core=fall((pitFace-vec2(-.017,.020))*vec2(11.,33.));
        vec3 coals=coalBed(pitFace,pulse);
        coals+=vec3(.88,.273,.045)*fire.x*sq(core)*(.49+.76*pulse);
        float occlusion=1.-.65*edge(inner-.002,74.)*smoothstep(.006,.036,abs(pitFace.y));
        coals*=occlusion*(.35+.65*smoothstep(-.047,.031,pitFace.y));
        c=mix(c,coals,cover(bed,.006));
    }

    float opening=max(abs(p.x+.022)-.25,max(p.y-.274,.033-p.y));
    if(opening<.025 && p.y>.031) {
        float back=cover(opening,.011);
        vec3 soot=masonry(p,vec2(.092,.044),key*.24);
        soot*=.46+.47*exp(-p.y*9.);
        c=mix(c,soot,back*.92);
        c+=key*vec3(.27,.151,.044)*exp(-sq(p.x*7.)-p.y*10.)*back;
    }
    float t=motion.x;
    vec2 plume=vec2((p.x+.029-.17*p.y)/.122,(p.y-.005)/(.108+.082*pulse+.028*fire.z));
    float vent=cover(abs(p.x+.02)-.229,.015);
    vec3 flame=flameVolume(plume,t,fuel.y,.89);
    flame+=flameVolume(vec2(plume.x*1.88-.23,plume.y*1.55),t+.71,fuel.y,1.02)*.63;
    float ashEdge=cloud(p*vec2(34.,89.));
    float ascending=smoothstep(-.012,.037,p.y+.029*(ashEdge-.45));
    c+=flame*vent*(.60+.88*pulse)*fire.x*ascending;
    c+=warm((p-vec2(-.024,.018))*vec2(14.,21.),.44)*cover(bed,.019)*.63;
    float rimMask=cover(basin,.004)*cover(abs(pitFace.y+.055+.024*pitFace.x)-.018,.004);
    float bevel=edge(pitFace.y+.042+.024*pitFace.x,215.);
    vec3 lipStone=masonry(pitFace+vec2(.024,-.041),vec2(.103,.061),key*.77);
    lipStone*=.62+.43*smoothstep(-.074,-.039,pitFace.y);
    lipStone+=key*vec3(.65,.29,.097)*bevel*(.36+.64*grit(pitFace));
    c=mix(c,lipStone,rimMask);
    c+=sparks(p-vec2(-.020,.044),.39,.53,.50+.49*pulse)*vent*fire.x;

    vec2 pipePoint=p-vec2(-.073,.50);
    float pipe=box(pipePoint,vec2(.055,.185));
    float barrel=sqrt(max(0.,1.-sq(pipePoint.x/.056)));
    float pipeSheen=edge(pipePoint.x+.021,53.);
    vec3 flue=vec3(.047,.051,.056)*(.55+.55*barrel+.24*grit(p))+
        vec3(.34,.150,.049)*fire.y*pipeSheen*exp(-max(0.,pipePoint.y+.135)*6.);
    flue+=vec3(.13,.11,.103)*edge(pipePoint.y+.116,188.)*barrel;
    c=mix(c,flue,cover(pipe,.0025)*(1.-smoothstep(.52,.67,p.y)));
    vec2 hoodPoint=p+vec2(.043,0.);
    float lower=.200+.035*hoodPoint.x;
    float hood=max(abs(hoodPoint.x+.18*(p.y-.20))-(.207-1.11*(p.y-.20)),
                   max(lower-p.y,p.y-.332));
    float flange=box(vec2(hoodPoint.x,p.y-lower+.004),vec2(.213,.010));
    float side=smoothstep(.064,.142,hoodPoint.x+.83*(p.y-.20));
    float lip=edge(p.y-lower-.006,260.);
    float glare=exp(-sq((hoodPoint.x+.043)/.16)-max(0.,p.y-lower)*18.);
    float seam=edge(hood,163.)*(.46+.44*side);
    vec3 steel=vec3(.061,.053,.048)*(.77+.47*grit(p))*(1.-.57*side);
    steel+=vec3(.62,.27,.078)*fire.y*glare*(.22+.67*lip+.32*seam)*(1.+pulse*.9);
    float rivet=oval(vec2((fract((hoodPoint.x+.015)*22.)-.5)/22.,p.y-lower-.004),vec2(.0039));
    steel*=1.-.45*cover(rivet-.001,.002);
    steel+=key*.58*edge(rivet,349.)*cover(abs(hoodPoint.x)-.19,.006);
    c=mix(c,steel,cover(min(hood,flange),.0025));

    vec2 socket=p-vec2(-.073,.337);
    float socketFace=box(socket,vec2(.063,.023));
    float ringRim=oval(socket-vec2(0.,.019),vec2(.064,.013));
    float flanged=min(socketFace,ringRim);
    float socketShade=edge(socket.y+.021,123.)*cover(abs(socket.x)-.082,.013);
    c*=1.-.57*socketShade;
    vec3 flangeMetal=flue*.81+key*vec3(.39,.17,.052)*edge(ringRim+.002,228.);
    float pin=length(vec2(abs(socket.x)-.051,socket.y+.005))-.0037;
    flangeMetal+=key*.47*edge(pin,360.);
    c=mix(c,flangeMetal,cover(flanged,.0025));

    vec2 tools=p-vec2(.416,.223);
    float rail=box(tools,vec2(.123,.009));
    float tongs=min(segment(tools,vec2(-.06,.002),vec2(-.072,-.186)),
                    segment(tools,vec2(-.062,-.017),vec2(-.035,-.169)))-.004;
    float hammer=min(box(tools-vec2(.034,-.025),vec2(.030,.017)),
                     segment(tools,vec2(.038,-.007),vec2(.03,-.155))-.006);
    float poker=segment(tools,vec2(.088,.01),vec2(.106,-.218))-.004;
    float hanging=min(rail,min(poker,min(tongs,hammer)));
    c*=1.-.63*cover(hanging-.008,.007);
    c=mix(c,metal(tools,hanging,length(key)*.76),cover(hanging,.002));

    float wide=smoothstep(.62,1.28,view.x);
    vec2 a=(p-vec2(mix(.251,.495,wide),mix(-.321,-.232,wide)))/mix(.69,1.,wide);
    a.y-=.036*a.x;
    float anvilFace=box(a-vec2(.024,.068),vec2(.137,.024));
    float horn=max(abs(a.y-.065)-max(.0,.026+.165*(a.x+.084)),
                   max(-a.x-.199,a.x+.062));
    float waist=max(abs(a.x-.028)-(.043+.64*abs(a.y-.003)),abs(a.y-.005)-.064);
    float heel=box(a-vec2(.022,-.062),vec2(.114,.022));
    float anvil=min(min(anvilFace,horn),min(waist,heel));
    float roundBlock=oval(a+vec2(.018,.089),vec2(.144,.040));
    float stump=box(a+vec2(.018,.195),vec2(.144,.105));
    vec3 steelLight=warm((p-vec2(.021,.039))*vec2(2.4,2.1),.29)*(1.+.71*pulse);
    vec3 blockSide=timber(a.yx)*(.16+.96*length(steelLight));
    float grainRing=edge(fract(length((a+vec2(.018,.089))*vec2(1.,3.2))*75.)-.5,13.);
    vec3 blockTop=vec3(.32,.21,.115)*(.49+.37*grit(a)+.21*grainRing)*(vec3(.17)+steelLight*1.7);
    c*=1.-.68*exp(-sq((a.x+.018)/.181)-sq((a.y+.287)/.044));
    c=mix(c,blockSide,cover(stump,.006));
    c=mix(c,blockTop,cover(roundBlock,.0035));
    float stumpTop=cover(roundBlock,.0035);
    float contact=exp(-sq((a.x-.022)/.117)-sq((a.y+.084)/.011));
    float castShade=exp(-sq((a.x-.066)/.100)-sq((a.y+.107+.19*(a.x-.022))/.023));
    c*=1.-stumpTop*clamp(.98*contact+.74*castShade,0.,.92);
    c+=steelLight*vec3(.31,.123,.039)*stumpTop*edge(roundBlock+.002,153.)*
        (1.-.87*castShade)*(1.-smoothstep(-.14,.048,a.x));
    vec3 anvilSteel=metal(a,anvil,length(steelLight)*1.64);
    anvilSteel+=vec3(.66,.38,.175)*steelLight.r*
        (edge(a.y-.086,153.)*cover(abs(a.x+.017)-.167,.032)+.28*edge(anvil+.002,238.));
    anvilSteel+=vec3(.041,.045,.054)*cover(anvilFace,.003)*(.45+.55*grit(a));
    c=mix(c,anvilSteel,cover(anvil,.0035));
    finishScene(c);
}
