vec3 saunaWood(vec2 q,vec3 key,float spacing) {
    float row=floor(q.y/spacing);
    float plank=hash(vec2(row,6.));
    float seam=(.5-abs(fract(q.y/spacing)-.5))*spacing;
    float joint=smoothstep(.0016,.0048,seam);
    float bevel=edge(seam-.004,265.)*step(.5,fract(q.y/spacing));
    vec3 wood=timber(q+vec2(.73*plank,.053*row))*(.60+.68*plank);
    return wood*(vec3(.11,.105,.106)+key*(.91+.51*bevel))*(.19+.81*joint);
}
vec3 saunaRocks(vec2 p,vec3 key) {
    vec3 rocks=vec3(.035,.031,.028);
    float grain=grit(p);
    for(int i=0;i<20;i++){
        float id=float(i);
        float row=floor(id/5.);
        float col=mod(id,5.);
        float tone=hash(vec2(id,3.));
        float r=.023+.027*hash(vec2(id,93.));
        vec2 centre=vec2(-.121+.059*col+.021*(tone-.5)+.011*mod(row,2.),
                         .105-.063*row+.028*(hash(vec2(id,45.))-.5));
        vec2 q=p-centre;
        if(abs(q.x)>r*1.41 || abs(q.y)>r*1.35) continue;
        float angle=tone*5.7;
        vec2 n=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*q;
        n+=.010*(vec2(noise(p*95.+id),noise(p*84.-id))-.5);
        vec2 axes=vec2(r*(.84+.24*tone),r*(.58+.42*hash(vec2(id,24.))));
        float bevel=oval(n,axes);
        float angularFace=(abs(n.x)+.91*abs(n.y))-r*(1.12+.18*tone);
        float shape=max(bevel,angularFace)+r*.14*(grain-.46);
        float contact=cover(shape-.005,.006);
        rocks*=1.-.68*contact;
        float normalZ=sqrt(max(.0,1.-dot(n/axes,n/axes)*.77));
        vec3 normal=normalize(vec3(q/r,normalZ*.78+.12));
        float face=max(.06,dot(normal,vec3(-.26,-.46,.85)));
        float heat=fall((centre-vec2(-.008,-.064))*vec2(8.7,11.))*
            (.18+.82*fire.x)*(.27+.77*hash(vec2(id,64.)));
        vec3 stone=mix(vec3(.046,.044,.043),vec3(.186,.163,.136),tone);
        stone*=(.39+.74*face)*(.58+.65*grain);
        float hotSide=smoothstep(-.30,.52,-q.y/r+.36*normal.x);
        stone+=vec3(.67,.138,.022)*heat*(hotSide*.44+edge(shape+.002,145.)*.41);
        stone+=key*vec3(.24,.17,.106)*face*.29;
        rocks=mix(rocks,stone,cover(shape,.0025));
    }
    return rocks;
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
    float benchX=mix(.336,.498,smoothstep(.72,1.51,view.x));
    for(int i=0;i<2;i++){
        float level=float(i);
        float y=-.114+level*.152;
        vec2 q=vec2(p.x-benchX,p.y-y-.055*p.x);
        float extent=mix(.266,.229,level);
        float projection=.035+.103*q.x;
        float top=max(abs(q.x)-extent,max(-q.y,q.y-projection-.046));
        float fascia=max(abs(q.x)-extent,max(q.y,-q.y-.035));
        float left=abs(q.x+.148)-.015;
        float right=abs(q.x-.154)-.015;
        float post=min(left,right);
        float bottom=-.119-.098*level;
        float leg=max(post,max(q.y+.022,bottom-q.y));
        float brace=segment(q,vec2(-.15,-.037),vec2(-.088,-.134))-.010;
        vec3 benchKey=warm((p-vec2(.017,.041))*vec2(2.42,3.8),.48);
        float under=cover(fascia-.029,.022)*exp(-9.*max(0.,-.041-q.y));
        float contact=exp(-sq((q.y-bottom+.010)/.018))*
            exp(-sq(max(0.,post)/.039));
        c*=1.-clamp(.65*under+.81*contact,0.,.9);
        c=mix(c,saunaWood(q.yx,benchKey*.66,.061)*.60,cover(min(leg,brace),.003));
        vec3 side=saunaWood(q,benchKey*.70,.036)*(.51+.49*smoothstep(-.035,-.004,q.y));
        c=mix(c,side,cover(fascia,.003));
        vec2 slatUv=vec2(q.x,q.y-.108*q.x);
        float junction=abs(fract(slatUv.y/.022)-.5)*.022;
        float plank=smoothstep(.0012,.0030,junction);
        vec3 slats=saunaWood(slatUv,benchKey*1.61,.022);
        slats+=benchKey*.33*edge(junction-.0032,326.);
        c*=1.-.36*cover(top-.005,.006)*(1.-plank);
        c=mix(c,slats,cover(top,.003)*plank);
    }
    float stoveContact=exp(-sq((p.y+.243)/.019))*max(exp(-sq((p.x+.100)/.042)),
        exp(-sq((p.x-.104)/.046)));
    float stoveCast=exp(-sq((p.x-.028)/.232)-sq((p.y+.233+.18*p.x)/.049));
    c*=1.-clamp(.81*stoveContact+.78*stoveCast,0.,.96);
    vec2 stack=p-vec2(-.048,.344);
    float flue=box(stack,vec2(.036,.260));
    float roundness=sqrt(max(0.,1.-sq(stack.x/.038)));
    float weld=edge(stack.y+.126,310.)+edge(stack.y-.118,290.);
    vec3 matte=vec3(.039,.042,.044)*(.54+.68*roundness+.22*grit(p))+
        vec3(.43,.198,.064)*fire.y*edge(stack.x+.012,46.)*exp(-max(0.,stack.y+.20)*6.);
    matte+=vec3(.079,.067,.053)*weld*(.46+.54*roundness);
    c=mix(c,matte,cover(flue,.0025)*(1.-smoothstep(.33,.56,p.y)));
    float foot=min(box(p-vec2(-.099,-.209),vec2(.019,.032)),
                   box(p-vec2(.104,-.209),vec2(.018,.032)));
    float stove=max(abs(p.x)-(.142+.077*(p.y+.07)),max(p.y-.116,-p.y-.2));
    float body=min(foot,stove);
    float grate=max(abs(p.x)-(.127+.077*(p.y+.07)),max(p.y-.121,-p.y-.119));
    vec3 iron=metal(p,body,length(key)*1.23);
    c=mix(c,iron,cover(body,.003));
    float cage=cover(grate,.0024);
    if(cage>.001){
        vec3 stone=saunaRocks(p,key);
        float ember=fall((p-vec2(0.,-.059))*vec2(9.,13.))*fire.x;
        vec2 wire=vec2(p.x+p.y*.47,p.x-p.y*.47)*74.;
        float mesh=min(abs(fract(wire.x)-.5),abs(fract(wire.y)-.5));
        float weave=smoothstep(.024,.068,mesh);
        vec3 filament=vec3(.042,.041,.039)+vec3(.16,.073,.024)*ember*edge(mesh-.039,21.);
        c=mix(c,mix(filament,stone,weave),cage);
    }
    float collar=oval(p-vec2(0.,.122),vec2(.150,.029));
    vec3 rim=metal(p,collar,length(key))+
        vec3(.29,.145,.057)*fire.y*edge(collar+.002,315.)*smoothstep(.104,.137,p.y);
    c=mix(c,rim,cover(collar,.0024));
    for(int i=0;i<7;i++){
        float id=float(i);
        float stoneId=hash(vec2(id,92.));
        vec2 position=vec2(-.108+id*.035+.011*(stoneId-.5),.132+.031*stoneId);
        float r=.011+.022*hash(vec2(id,15.));
        vec2 q=p-position;
        float cap=oval(q+vec2(.003*noise(p*160.+id)),vec2(r,r*(.58+.29*stoneId)));
        vec3 rocky=vec3(.093,.084,.073)*(.54+.57*grit(p))*(.58+.46*stoneId);
        rocky+=key*vec3(.26,.17,.079)*edge(cap+.004,139.)*(.35+.65*stoneId);
        c=mix(c,rocky,cover(cap,.0029));
    }
    vec2 socket=p-vec2(-.048,.155);
    float pipeCollar=max(abs(socket.x)-.050,abs(socket.y)-.015);
    float collarRim=oval(socket-vec2(0.,.012),vec2(.050,.012));
    float sleeve=min(pipeCollar,collarRim);
    vec3 collarSteel=metal(socket,sleeve,length(key)*1.8)+
        vec3(.38,.22,.11)*fire.y*(edge(collarRim+.002,223.)+.26*edge(socket.x+.018,70.));
    c*=1.-.52*cover(sleeve-.011,.012);
    c=mix(c,collarSteel,cover(sleeve,.0022));
    vec2 hatch=p-vec2(.013,-.156);
    float door=box(hatch,vec2(.085,.028));
    float slit=box(hatch+vec2(.014,.0),vec2(.041,.011));
    vec3 glass=vec3(.12,.041,.016)+turbulentFlame(vec2((hatch.x+.01)/.025,(hatch.y+.013)/.031),t, fuel.y)*fire.x*.53;
    c=mix(c,metal(hatch,door,length(key)*1.2),cover(door,.002));
    c=mix(c,glass,cover(slit,.002)*(1.-.6*detail.w));
    float latch=segment(hatch,vec2(.041,.001),vec2(.101,-.008))-.004;
    c=mix(c,metal(hatch,latch,length(key)*1.6),cover(latch,.002));

    float rise=p.y-.136;
    if(rise>-.015 && rise<.51 && abs(p.x)<.39){
        float pulse=.51+.49*pow(.5+.5*cos((t-5.8)*1.35),5.);
        if(reduced>0.) pulse=mix(pulse,.6,reduced);
        float density=0.;
        int count=detail.x>1.5?4:2;
        for(int i=0;i<4;i++){
            if(i>=count) break;
            float depth=(float(i)+.5)/float(count)-.5;
            float y=max(0.,rise);
            float drift=.31*y+depth*(.065+.36*y)+.035*sin(.64*t+depth*3.)*smoothstep(.01,.18,y);
            float curl=(noise(vec2(y*7.7-t*.59,17.+depth*4.))-.5)*(.027+.44*y);
            float x=p.x-drift-curl;
            float width=.036+.38*y;
            vec2 flow=vec2(x*19.+depth*4.1,y*13.-t*.97);
            float sheet=cloud(flow+vec2(noise(flow*.77),depth));
            float filaments=smoothstep(.29,.83,sheet);
            density+=exp(-sq(x/width))*filaments*(1.-.48*depth)/float(count);
        }
        float opacity=density*pulse*(.60+.85*detail.y)*(.74+.59*fuel.x)*
            smoothstep(-.006,.032,rise)*(1.-smoothstep(.12,.48,rise));
        vec3 scatter=mix(vec3(.187,.181,.177),vec3(.57,.351,.174),exp(-max(0.,rise)*8.));
        c=mix(c,scatter+key*.56,clamp(opacity,0.,.68));
    }
    float foreground=uv.x-.95+.42*(uv.y-.12);
    c=mix(c,vec3(.027,.021,.020),smoothstep(-.012,.025,foreground)*cover(uv.y-.17,.04));
    finishScene(c);
}
