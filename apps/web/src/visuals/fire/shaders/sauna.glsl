vec3 saunaWood(vec2 q,vec3 key,float spacing) {
    float row=floor(q.y/spacing);
    float gap=(.5-abs(fract(q.y/spacing)-.5))*spacing;
    float joint=smoothstep(.0012,.0045,gap);
    float bevel=edge(gap-.005,249.)*step(.5,fract(q.y/spacing));
    vec3 wood=timber(q+vec2(0.,.061*row))*(.72+.44*hash(vec2(row,6.)));
    return wood*(vec3(.12,.111,.109)+key*(.91+.43*bevel))*(.26+.74*joint);
}
void main() {
    vec2 p=scenePoint();
    float t=motion.x;
    vec3 key=warm((p-vec2(-.011,-.033))*vec2(2.5,3.4),.46);
    vec2 wall=vec2(p.x,p.y-.125*p.x);
    vec3 c=saunaWood(wall,key*.93,.054);
    float corner=p.x-.464+.048*p.y;
    vec2 returnWall=vec2(p.x,p.y+.13*(p.x-.46)-.059);
    c=mix(c,saunaWood(returnWall,key*.48,.055),smoothstep(-.006,.009,corner));
    c*=1.-.45*edge(corner,80.);
    float floorLine=-.22+.091*p.x;
    vec2 floorUV=vec2(p.x/max(.21,1.15-floorLine+p.y),p.y-p.x*.30);
    c=mix(c,saunaWood(floorUV,key*.77,.078)*.69,cover(p.y-floorLine,.006));
    c*=1.-.61*edge(p.y-floorLine,96.);
    for(int i=0;i<2;i++){
        float y=-.086+float(i)*.154;
        vec2 q=vec2(p.x-.51,p.y-y-.055*p.x);
        float extent=mix(.235,.212,float(i));
        float bench=max(abs(q.x)-extent,max(q.y-.043+.093*q.x,-q.y-.025));
        float leg=box(q+vec2(.11,.084),vec2(.018,.075));
        c*=1.-.68*cover(bench-.014,.019);
        c=mix(c,saunaWood(q.yx,key*.74,.053)*.61,cover(leg,.003));
        vec3 slats=saunaWood(q,key*1.17,.017);
        slats*=mix(.48,1.,smoothstep(-.011,.005,q.y));
        slats+=key*.21*edge(q.y+.007,291.);
        c=mix(c,slats,cover(bench,.003));
    }
    c*=1.-.87*exp(-sq(p.x/.205)-sq((p.y+.217)/.052));
    vec2 stack=p-vec2(-.062,.293);
    float flue=box(stack,vec2(.043,.301));
    vec3 matte=metal(stack,flue,length(key))+
        vec3(.14,.060,.026)*fire.y*edge(stack.x+.021,29.)*exp(-max(0.,stack.y)*8.);
    c=mix(c,matte,cover(flue,.003));
    float foot=min(box(p-vec2(-.099,-.209),vec2(.019,.032)),
                   box(p-vec2(.104,-.209),vec2(.018,.032)));
    float stove=max(abs(p.x)-(.142+.077*(p.y+.07)),max(p.y-.116,-p.y-.2));
    float body=min(foot,stove);
    float grate=max(abs(p.x)-(.127+.077*(p.y+.07)),max(p.y-.121,-p.y-.119));
    vec3 iron=metal(p,body,length(key)*1.23);
    c=mix(c,iron,cover(body,.003));
    float cage=cover(grate,.0024);
    if(cage>.001){
        vec2 weathered=p+.012*(vec2(noise(p*54.),noise(p*49.+7.))-.5);
        vec2 cell=weathered*vec2(28.,25.);
        float row=floor(cell.y);
        cell.x+=row*.47;
        vec2 id=floor(cell);
        float stoneId=hash(id);
        vec2 fac=fract(cell)-.5;
        float cut=length(fac*vec2(1.0,.94))+.13*noise(p*191.+stoneId);
        float bare=smoothstep(.44,.62,cut);
        float heat=fall((p-vec2(-.017,-.068))*vec2(8.7,13.))*(.16+.84*fire.x);
        float ember=heat*(.34+.66*noise(p*49.+stoneId));
        vec3 stone=vec3(.067,.064,.061)*(.5+grit(p))*(.68+.54*stoneId);
        stone+=vec3(1.02,.244,.042)*ember*(.17+.54*bare)*(.48+.52*stoneId);
        stone*=.8+.37*clamp(fac.y-fac.x,-.4,.7);
        vec2 wire=vec2(p.x+p.y*.47,p.x-p.y*.47)*74.;
        float mesh=abs(fract(wire.x)-.5);
        mesh=min(mesh,abs(fract(wire.y)-.5));
        float weave=smoothstep(.015,.071,mesh);
        vec3 filament=vec3(.046,.044,.042)+vec3(.16,.073,.024)*ember*edge(mesh-.039,21.);
        c=mix(c,mix(filament,stone,weave),cage);
    }
    float collar=oval(p-vec2(0.,.127),vec2(.15,.021));
    c=mix(c,metal(p,collar,length(key)),cover(collar,.0024));
    float cap=1.;
    for(int i=0;i<8;i++){
        float id=float(i);
        vec2 pebble=vec2(-.113+id*.032,.141+.028*hash(vec2(id,92.)));
        float r=.015+.013*hash(vec2(id,15.));
        cap=min(cap,oval(p-pebble+vec2(.002*noise(p*185.)),vec2(r,r*.68)));
    }
    vec3 capStone=vec3(.077,.071,.061)*(.60+.57*grit(p))+key*.12*edge(cap+.004,119.);
    c=mix(c,capStone,cover(cap,.0029));
    vec2 hatch=p-vec2(.013,-.156);
    float door=box(hatch,vec2(.085,.028));
    float slit=box(hatch+vec2(.014,.0),vec2(.041,.011));
    vec3 glass=vec3(.12,.041,.016)+turbulentFlame(vec2((hatch.x+.01)/.025,(hatch.y+.013)/.031),t, fuel.y)*fire.x*.53;
    c=mix(c,metal(hatch,door,length(key)*1.2),cover(door,.002));
    c=mix(c,glass,cover(slit,.002)*(1.-.6*detail.w));
    float latch=segment(hatch,vec2(.041,.001),vec2(.101,-.008))-.004;
    c=mix(c,metal(hatch,latch,length(key)*1.6),cover(latch,.002));

    float rise=max(0.,p.y-.135);
    float steamPulse=.53+.47*pow(.5+.5*cos((t-5.8)*1.35),5.);
    float swirl=.145*rise+.044*sin(rise*18.-t*.81)*smoothstep(.0,.23,rise);
    float fog=fall(vec2((p.x-swirl)/(.074+.71*rise),rise*1.65));
    float plume=cloud(vec2((p.x-swirl)*12.,rise*14.-t*.73));
    float steam=smoothstep(.16,.71,plume)*fog*steamPulse*(.25+.75*detail.y)*
        (.46+.62*fuel.x)*smoothstep(.0,.042,rise)*exp(-rise*2.15);
    c=mix(c,vec3(.28,.221,.162)+key*.56,steam*1.42);
    float foreground=uv.x-.95+.42*(uv.y-.12);
    c=mix(c,vec3(.027,.021,.020),smoothstep(-.012,.025,foreground)*cover(uv.y-.17,.04));
    finishScene(c);
}
