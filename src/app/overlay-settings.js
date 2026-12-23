const profiles=require('../game/hero-profiles');

const switches = Object.freeze({
  screamOverlay:true, gamePanel:true, gameNotices:true, obsEnabled:true, obsLive:false,
  screamEnabled:false, selectHeroBeforeCast:false,
});
function displayOptions(raw) {
  const {gamePanel,gameNotices,obsEnabled,obsLive}=raw;
  return {gamePanel,gameNotices,obsEnabled,obsLive,hudScale:raw.hudScale,hudOpacity:raw.hudOpacity};
}
function overlaySettings(raw, previous={}) {
  const input={...previous,...raw};
  const out={};
  for(const [key,fallback] of Object.entries(switches)){
    out[key]=typeof raw[key]==='boolean'?raw[key]:
      typeof previous[key]==='boolean'?previous[key]:fallback;
  }
  for(const [key,min,max,fallback] of /** @type {[string,number,number,number][]} */ ([['hudScale',60,160,100],['hudOpacity',20,100,100],['confidence',0,100,0]])){
    const value=input[key];
    out[key]=Number.isFinite(value)?Math.min(max,Math.max(min,Math.round(value))):fallback;
  }
  out.screamThresholds=profiles.normalizeScreamThresholds(input.screamThresholds);
  out.screamStartDb=profiles.normalizeScreamStartDb(input.screamStartDb,out.screamThresholds);
  out.abilityHoldMs=profiles.normalizeAbilityHolds(input.abilityHoldMs);
  out.screamHoldMs=profiles.normalizeScreamHoldMs(input.screamHoldMs);
  return out;
}
module.exports={overlaySettings,displayOptions};
