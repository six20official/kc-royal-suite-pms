/* Floating theme: gentle 3D tilt on cards while the pointer moves over them.
   Visual only. Skipped for touch screens and for people who prefer reduced motion. */
(function(){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches||matchMedia('(hover: none)').matches)return;
  const SELECTOR='.roomcard,.summary>div,.salesCard,.roomTile.isAvailable';
  document.addEventListener('pointermove',function(e){
    const card=e.target.closest&&e.target.closest(SELECTOR);
    if(!card)return;
    const r=card.getBoundingClientRect();
    const x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;
    card.style.setProperty('--rx',(-y*7).toFixed(2)+'deg');
    card.style.setProperty('--ry',(x*9).toFixed(2)+'deg');
  },{passive:true});
  document.addEventListener('pointerout',function(e){
    const card=e.target.closest&&e.target.closest(SELECTOR);
    if(card&&!card.contains(e.relatedTarget)){card.style.removeProperty('--rx');card.style.removeProperty('--ry');}
  },{passive:true});
})();
