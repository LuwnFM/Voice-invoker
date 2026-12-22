const profiles=require('../game/hero-profiles');

const switches = Object.freeze({
  screamOverlay:true, gamePanel:true, gameNotices:true, obsEnabled:true, obsLive:false,
  screamEnabled:false, selectHeroBeforeCast:false,
});
function displayOptions(raw) {
  const {gamePanel,gameNotices,obsEnabled,obsLive}=raw;
  return {gamePanel,gameNotices,obsEnabled,obsLive};
}
function overlaySettings(raw, previous={}) {
  const input={...previous,...raw};
  const out={};
  for(const [key,fallback] of Object.entries(switches)){
    out[key]=typeof raw[key]==='boolean'?raw[key]:
      typeof previous[key]==='boolean'?previous[key]:fallback;
  }
  out.screamThresholds=profiles.normalizeScreamThresholds(input.screamThresholds);
  out.screamStartDb=profiles.normalizeScreamStartDb(input.screamStartDb,out.screamThresholds);
  out.abilityHoldMs=profiles.normalizeAbilityHolds(input.abilityHoldMs);
  out.screamHoldMs=profiles.normalizeScreamHoldMs(input.screamHoldMs);
  return out;
}
module.exports={overlaySettings,displayOptions};
