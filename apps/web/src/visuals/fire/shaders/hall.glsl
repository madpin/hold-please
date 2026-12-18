uniform sampler2D hearthRoom;
uniform bool hasHearth;
uniform vec3 hearthOrigin;
uniform vec2 hearthWobble;
uniform float hearthZoom;
void main() {
    float aspect=view.x/view.y;
    vec2 scale=vec2(max(aspect,1.),1./min(aspect,1.))/hearthZoom;
    vec2 p=hasHearth?(uv-hearthOrigin.xy)*scale:scenePoint();
    vec2 lamp=hearthWobble*scale;
    vec3 c=stoneHall(p,lamp,-.205);
    if(hasHearth) {
        float chimney=max(abs(p.x)-.317,-p.y-.155);
        float body=max(abs(p.x)-.378,max(p.y-.421,-p.y-.191));
        float blend=max(cover(chimney,.067)*smoothstep(.37,.45,p.y)*.67,cover(body,.055));
        vec3 hearth=texture(hearthRoom,uv).rgb*4.;
        float spill=smoothstep(.303,.399,abs(p.x))*smoothstep(-.19,.02,p.y);
        c=mix(c,hearth*(1.-.40*spill),blend);
        c*=1.-.36*edge(p.y+.189,67.)*cover(abs(p.x)-.36,.055);
    }
    float nearEdge=uv.y+.055*uv.x-.083;
    c=mix(c,vec3(.021,.024,.029)+warm(p*2.,1.)*.052*edge(nearEdge,63.),
          cover(nearEdge,.022));
    finishScene(c);
}
