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
    float benchX=mix(.336,.498,smoothstep(.72,1.51,view.x));
    for(int i=0;i<2;i++){
        float y=-.114+float(i)*.152;
        vec2 q=vec2(p.x-benchX,p.y-y-.055*p.x);
        float extent=mix(.266,.229,float(i));
        float projection=.035+.103*q.x;
        float top=max(abs(q.x)-extent,max(-q.y,q.y-projection-.046));
        float fascia=max(abs(q.x)-extent,max(q.y,-q.y-.042));
        float leg=box(q+vec2(.15,.087),vec2(.019,.093));
        float brace=segment(q,vec2(-.15,-.037),vec2(-.088,-.142))-.011;
        vec3 benchKey=warm((p-vec2(.017,.041))*vec2(2.42,3.8),.48);
        float shadow=cover(fascia-.029,.022)*exp(-9.*max(0.,-.041-q.y));
        c*=1.-.72*shadow;
        c=mix(c,saunaWood(q.yx,benchKey*.59,.061)*.52,cover(min(leg,brace),.003));
        vec3 side=saunaWood(q,benchKey*.66,.042)*(.53+.47*smoothstep(-.044,-.004,q.y));
        c=mix(c,side,cover(fascia,.003));
        vec2 slatUv=vec2(q.x,q.y-.108*q.x);
        vec3 slats=saunaWood(slatUv,benchKey*1.52,.021);
        slats+=benchKey*.21*edge(q.y-.001,182.);
        c=mix(c,slats,cover(top,.003));
    }
    c*=1.-.87*exp(-sq(p.x/.205)-sq((p.y+.217)/.052));
    vec2 stack=p-vec2(-.048,.344);
    float flue=box(stack,vec2(.037,.240));
    float roundness=sqrt(max(0.,1.-sq(stack.x/.038)));
    float weld=edge(stack.y+.126,310.)+edge(stack.y-.118,290.);
    vec3 matte=vec3(.039,.042,.044)*(.54+.68*roundness+.22*grit(p))+
        vec3(.43,.198,.064)*fire.y*edge(stack.x+.012,46.)*exp(-max(0.,stack.y+.20)*6.);
    matte+=vec3(.079,.067,.053)*weld*(.46+.54*roundness);
    c=mix(c,matte,cover(flue,.0025)*(1.-smoothstep(.47,.57,p.y)));
    float foot=min(box(p-vec2(-.099,-.209),vec2(.019,.032)),
                   box(p-vec2(.104,-.209),vec2(.018,.032)));
    float stove=max(abs(p.x)-(.142+.077*(p.y+.07)),max(p.y-.116,-p.y-.2));
    float body=min(foot,stove);
    float grate=max(abs(p.x)-(.127+.077*(p.y+.07)),max(p.y-.121,-p.y-.119));
    vec3 iron=metal(p,body,length(key)*1.23);
    c=mix(c,iron,cover(body,.003));
    float cage=cover(grate,.0024);
    if(cage>.001){
        vec2 cell=p*vec2(27.,22.);
        cell+=.42*vec2(noise(cell*.8+1.),noise(cell*.91+12.));
        vec4 pebble=pebbleField(cell);
        float roundEdge=length(pebble.xy*vec2(.91,1.08))-(.36+.30*pebble.w);
        float stipple=.026*(noise(p*148.)-.47);
        float gap=min(pebble.z,-roundEdge+stipple);
        float pit=1.-smoothstep(.005,.15,gap);
        float shape=smoothstep(.009,.31,gap);
        float heat=fall((p-vec2(.003,-.062))*vec2(8.7,13.))*(.12+.94*fire.x);
        float ember=heat*(.19+.81*pow(pebble.w,1.6));
        vec3 normal=normalize(vec3(pebble.xy*1.46,.36+.65*shape));
        float facing=max(.03,dot(normal,vec3(-.32,-.48,.81)));
        vec3 stone=mix(vec3(.047,.046,.043),vec3(.16,.145,.12),pebble.w);
        stone*=(.36+.72*facing)*(.68+.52*grit(p));
        stone+=vec3(1.02,.244,.042)*ember*(.013+.43*pit+.19*facing);
        stone*=.39+.61*smoothstep(-.063,.078,gap);
        vec2 wire=vec2(p.x+p.y*.47,p.x-p.y*.47)*74.;
        float mesh=abs(fract(wire.x)-.5);
        mesh=min(mesh,abs(fract(wire.y)-.5));
        float weave=smoothstep(.022,.071,mesh);
        vec3 filament=vec3(.046,.044,.042)+vec3(.16,.073,.024)*ember*edge(mesh-.039,21.);
        c=mix(c,mix(filament,stone,weave),cage);
    }
    float collar=oval(p-vec2(0.,.122),vec2(.150,.029));
    vec3 rim=metal(p,collar,length(key))+
        vec3(.29,.145,.057)*fire.y*edge(collar+.002,315.)*smoothstep(.104,.137,p.y);
    c=mix(c,rim,cover(collar,.0024));
    for(int i=0;i<8;i++){
        float id=float(i);
        float stoneId=hash(vec2(id,92.));
        vec2 position=vec2(-.113+id*.032,.134+.026*stoneId);
        float r=.012+.016*hash(vec2(id,15.));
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
        float density=0.;
        int count=detail.x>1.5?4:2;
        for(int i=0;i<4;i++){
            if(i>=count) break;
            float depth=(float(i)+.5)/float(count)-.5;
            float y=max(0.,rise);
            float drift=.23*y+depth*(.062+.27*y);
            float curl=(noise(vec2(y*7.7-t*.59,17.+depth*4.))-.5)*(.027+.44*y);
            float x=p.x-drift-curl;
            float width=.029+.30*y;
            vec2 flow=vec2(x*19.+depth*4.1,y*13.-t*.97);
            float sheet=cloud(flow+vec2(noise(flow*.77),depth));
            float filaments=smoothstep(.29,.83,sheet);
            density+=exp(-sq(x/width))*filaments*(1.-.48*depth)/float(count);
        }
        float opacity=density*pulse*(.46+.72*detail.y)*(.74+.59*fuel.x)*
            smoothstep(-.006,.032,rise)*(1.-smoothstep(.12,.48,rise));
        vec3 scatter=mix(vec3(.187,.181,.177),vec3(.57,.351,.174),exp(-max(0.,rise)*8.));
        c=mix(c,scatter+key*.56,clamp(opacity,0.,.74));
    }
    float foreground=uv.x-.95+.42*(uv.y-.12);
    c=mix(c,vec3(.027,.021,.020),smoothstep(-.012,.025,foreground)*cover(uv.y-.17,.04));
    finishScene(c);
}
