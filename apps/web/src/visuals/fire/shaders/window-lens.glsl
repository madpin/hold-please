// The shared glass pass supplies the cap coordinates, runners and wiped tracks.
#ifdef LITE
  // The pane is small even at full resolution. Keep the sparse large lenses on lite.
  pinned(field,pd,7.,24.6,chance*.5*unit*unit,wake,2.);
#endif
  vec2 paneUV=paneCoordinates();
  // A coalesced runner briefly holds its weight, slips, then thins along its old path.
  float cycle=time*(.018+.016*density)+.21+.13*hash(vec2(layoutSeed,26.));
  float slip=fract(cycle);
  float progress=.62*slip+.38*smoothstep(.24,.57,slip);
  float headY=1.04-1.22*progress;
  float pathX=.13+.22*hash(vec2(layoutSeed+floor(cycle),75.))
             +.008*sin(uv.y*17.+layoutSeed);
  float headRadius=(.024+.007*mass)*smoothstep(.04,.34,density);
  vec2 relative=vec2((uv.x-pathX)*aspect,uv.y-headY);
  vec2 cap=relative/max(.0001,headRadius);
  cap.x*=1.+.21*clamp(cap.y,-.7,1.);
  cap.y*=.82+.08*sin(slip*14.);
  if(headRadius>.0001) bead(field,cap,2.38);
  float behind=smoothstep(.004,.035,relative.y)*(1.-smoothstep(.10,.42,relative.y));
  float stream=exp(-abs(relative.x)/max(.0003,headRadius*.23))*behind*smoothstep(.04,.34,density);
  float corner=pow(abs(paneUV.x*2.-1.),1.8)*pow(1.-paneUV.y,2.);
  float fog=glass*(.016+.68*corner)*(.46+.54*noise(p*9.))*(1.-wake);
  vec3 wet=textureLod(scene,paneUV+vec2(dx*wake*.28/aspect,0.),.25+blur*.45).rgb*4.;
  wet=mix(wet,textureLod(scene,paneUV,3.).rgb*4.+vec3(.067,.080,.093),fog);
  float channel=dx/max(width,.0001);
  wet+=trail*(exp(-abs(channel+.84)*6.)*.048-exp(-abs(channel-.75)*5.)*.032);
  if(streaks) {
    float runnel=max(stream,wake*running*(1.-smoothstep(.15,1.3,abs(channel))));
    vec2 streakUV=hearthOrigin+(vec2(.5,.4)-paneUV)*hearthSpan*.7;
    vec3 streakLight=texture(interiorMap,streakUV+vec2(dx,.06)).rgb
                    +texture(interiorMap,streakUV-vec2(dx,.06)).rgb;
    wet=wet*(1.-.09*track)+runnel*.25*streakLight;
  }
  float d=field.z;
  float pixel=max(.015,fwidth(d));
  float coverage=1.-smoothstep(-.85*pixel,.85*pixel,d);
  if(coverage>0. && d<1.) {
    vec2 q=field.xy;
    float h=fract(field.w), r2=min(dot(q,q),1.);
    float magnification=mix(2.35,3.10,h);
    vec2 axis=hearthOrigin+(paneUV-.5)*hearthSpan*.044;
    vec2 bend=q*hearthSpan/magnification*(.90+.35*r2);
    vec2 image=axis-bend;
    vec2 spread=hearthSpan*min(pixel,.28)*.10;
    vec3 hearth=.5*(texture(interiorMap,image+spread).rgb+
                    texture(interiorMap,image-spread).rgb);
    hearth.r=mix(hearth.r,texture(interiorMap,image-bend*.016).r,.55);
    hearth.b=mix(hearth.b,texture(interiorMap,image+bend*.018).b,.55);
    hearth*=4.;
    vec2 through=paneUV-q*vec2(.16/aspect,.20)*(1.+.45*r2);
    vec3 exterior=textureLod(scene,through,.45+blur*.4).rgb*4.;
    float resolved=1.-smoothstep(.15,.55,pixel);
    float fresnel=smoothstep(.43,1.,r2);
    vec3 transmission=mix(wet,exterior,.67);
    float focus=resolved*(1.-.30*fresnel);
    vec3 lens=mix(transmission,transmission*.54+hearth*1.12,focus)+hearth*.06;
    lens*=1.04-.30*fresnel;
    vec2 sun=(q-vec2(-.59,-.48))*vec2(4.,8.);
    vec2 skyRim=(q-vec2(.59,.53))*vec2(7.,4.);
    lens+=vec3(.68,.30,.072)*exp(-dot(sun,sun))*(.36+.64*resolved)
         +vec3(.10,.17,.24)*exp(-dot(skyRim,skyRim))*(.55+strike);
    wet=mix(wet,lens,coverage);
  }
  color=vec4(max(wet,0.)*.25+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}
void main() {
  vec2 sheet=uv*vec2(aspect,1.);
  vec2 clusters=vec2(noise(sheet*5.2+layoutSeed),noise(sheet*4.8+9.+layoutSeed))-.5;
  vec2 ripples=vec2(noise(sheet*31.+11.),noise(sheet*42.+8.))-.5;
  vec2 displacement=(clusters*.029+ripples*.009)/vec2(aspect,1.);
  shadeWater(uv+displacement);
}
