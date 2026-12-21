function applyDayContent(day, config) {
  if (!day || !config) return;
  day.guest = day.guest || {};
  day.technical = day.technical || {};
  if (config.title != null) day.guest.title = String(config.title);
  if (config.narrative != null) day.guest.narrative = String(config.narrative);
  if (Array.isArray(config.meals)) day.guest.meals = config.meals.filter(Boolean);
  if (config.routeTitle != null) day.technical.routeTitle = String(config.routeTitle);
  if (Array.isArray(config.routeSegments)) day.technical.routeSegments = config.routeSegments.filter(Boolean);
  if (Array.isArray(config.schedule)) {
    const existingSchedule = Array.isArray(day.schedule) ? day.schedule : [];
    day.schedule = config.schedule.map((item, index) => {
      const existing = existingSchedule[index] || {};
      return {
        time: item.time || "",
        title: item.title || "",
        plainNote: item.plainNote == null ? (existing.plainNote || "") : item.plainNote,
        note: item.note || "",
        alertNote: item.alertNote == null ? (existing.alertNote || "") : item.alertNote,
        infoBox: item.infoBox == null ? (existing.infoBox || "") : item.infoBox,
        kind: item.kind === "optional" ? "optional" : "included",
        hideKindChip: item.hideKindChip == null ? !!existing.hideKindChip : !!item.hideKindChip,
        showMyMap: item.showMyMap == null ? !!existing.showMyMap : !!item.showMyMap,
        myMapUrl: item.myMapUrl == null ? (existing.myMapUrl || "") : item.myMapUrl,
        myMapLabel: item.myMapLabel == null ? (existing.myMapLabel || "") : item.myMapLabel,
        meetingPoint: item.meetingPoint == null ? (existing.meetingPoint || null) : item.meetingPoint,
        disableMeetingPoint: item.disableMeetingPoint == null ? !!existing.disableMeetingPoint : !!item.disableMeetingPoint
      };
    }).filter((item) => item.time || item.title || item.plainNote || item.note || item.alertNote || item.infoBox);
  }
}

function applyOptionalContent(optional, config) {
  if (!optional || !config) return;
  if (config.description != null) optional.description = String(config.description);
  if (config.imageUrl != null) optional.imageUrl = String(config.imageUrl);
  if (config.price && typeof config.price === "object") {
    optional.price = {
      currency: config.price.currency || optional.price?.currency || "€",
      amount: config.price.amount === "" || config.price.amount == null ? optional.price?.amount : Number(config.price.amount)
    };
  }
}

function applyHostContent(config) {
  if (!config) return;
  tour.hostDefaults = tour.hostDefaults || {};
  if (config.secondaryHost != null) tour.hostDefaults.secondaryHost = String(config.secondaryHost);
  if (config.secondaryHostLabel != null) tour.hostDefaults.secondaryHostLabel = String(config.secondaryHostLabel);
  if (config.secondaryHostBio != null) tour.hostDefaults.secondaryHostBio = String(config.secondaryHostBio);
}

function applyAdminContentOverrides() {
  applyHostContent(getHostContentConfig());
  (tour.days || []).forEach((day) => {
    const config = getDayContentConfig(day.number);
    const bundled = JSON.parse(JSON.stringify(day));
    applyDayContent(day, config);
    applyOctoberScheduleUpdates(day, config?.scheduleRevision);
    applyDecemberScheduleUpdates(day, config, bundled);
    (day.optionals || []).forEach((optional) => {
      applyOptionalContent(optional, getOptionalContentConfig(optional.title));
      if (optional.experienceId==='piazzas-and-fountains-of-rome' && getOptionalContentConfig(optional.title)?.contentRevision!=='20261002-details' && optional.price?.amount===55) optional.price.amount=57;
    });
  });
}

// Apply the requested December changes to older saved admin content as well as
// bundled content. Later admin saves carry the new revision and remain editable.
function applyDecemberScheduleUpdates(day, config, bundled) {
  if (!config || config.scheduleRevision === '20261221-paris') return;
  if (day.number === 2) {
    const row = day.schedule.find(item => item.time === '14:20' && /Depart (Boppard|St\. Goar)/.test(item.title));
    if (row) { row.time = '14:15'; row.title = 'Depart St. Goar'; }
  }
  if (day.number === 4) {
    const row = day.schedule.find(item => /Falciani|Meet for dinner/i.test(item.title));
    const dinner = bundled.schedule.find(item => /Falciani/i.test(item.title));
    if (row && dinner) {
      row.time = dinner.time;
      row.title = dinner.title;
      row.meetingPoint = dinner.meetingPoint;
      row.disableMeetingPoint = false;
    }
  }
  if (day.number === 10) {
    day.guest.narrative = bundled.guest.narrative;
    day.guest.meals = bundled.guest.meals;
    day.schedule = day.schedule.filter(item => !/cabaret|nouvelle eve|show finishes|local coach for hotel/i.test(item.title));
    const cruise = day.schedule.find(item => /Seine.*cruise/i.test(item.title));
    if (cruise) { cruise.title = 'Seine Cruise and Paris Icons'; cruise.kind = 'optional'; cruise.note = 'Optional Experience.'; }
    const dinner = day.schedule.find(item => /included dinner/i.test(item.title));
    if (dinner) { dinner.kind = 'included'; dinner.note = ''; }
    else day.schedule.push(bundled.schedule.find(item => /included dinner/i.test(item.title)));
    if (!day.schedule.some(item => /Trocad[eé]ro/i.test(item.title))) day.schedule.push(bundled.schedule.find(item => /Trocad[eé]ro/i.test(item.title)));
    if (!day.schedule.some(item => /Arrive hotel/i.test(item.title))) day.schedule.push(bundled.schedule.find(item => /Arrive hotel/i.test(item.title)));
    day.schedule = day.schedule.filter(Boolean).sort((a,b) => a.time.localeCompare(b.time));
  }
  if (day.number === 11) {
    day.schedule = bundled.schedule;
    day.guest.narrative = bundled.guest.narrative;
    day.guest.meals = bundled.guest.meals;
  }
}
