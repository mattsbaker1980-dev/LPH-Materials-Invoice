/* LPH C&T counting rules — ONE copy, shared by:
 *   - Job Review technician report (report.html)
 *   - LPH Performance Tracker (mattsbaker1980-dev/LPH-Performance-Tracker), which loads this file
 *     and runs it over this repo's data/review/<month>.slim.json files.
 * Change the rules here and both tools change together.
 *
 * Demand vs System Check (SPP) calls, counted the way the Nexstar C&T Mgr reports count them
 * (the C&T is the source of truth for conversion and average sale):
 *  - Calls run: opportunity calls in a System Check or Demand/Sewer Service business unit. COD system checks are a
 *    separate C&T category and aren't counted. A $0 demand visit where nothing converted and no option was
 *    presented isn't counted as a call run; neither is a $0 Sewer Service call that didn't sell.
 *  - Warranty: ServiceTitan's Warranty box, OR a $0 visit that sold nothing where the only work billed is a warranty
 *    task (WARR...) or every option is a $0 warranty option (the box was left unchecked).
 *  - Money calls: calls ServiceTitan marks converted; system checks where a repair task was billed (retail R- items
 *    like a bag of salt don't count); plus "Sold Work" follow-ups and paid "Warranty Repair" visits that brought in
 *    revenue (counted as money calls, not as calls run).
 *  - Sales: invoiced revenue (credit/refund invoices subtracted), so average sale = revenue / money calls.
 */
(function(root){
  var OPT = {sewerFollowNoMoney:true, sewerPaidIsMoney:true, zeroDemand:'noOptions'};
  var NO_OPTION_EXEMPT = /(sold work|non-repair|install(?!.*estimate)|warranty|recall|callback|punch|permit|inspection only|follow up)/i;

  function dept(bu){ var s=String(bu||'').toLowerCase(); if(s.indexOf('hvac')>-1) return s.indexOf('install')>-1 ? 'HVAC Install' : 'HVAC Service'; if(s.indexOf('elec')>-1) return 'Electrical'; if(s.indexOf('sewer')>-1) return s.indexOf('install')>-1 ? 'Sewer Install' : 'Sewer Service'; if(s.indexOf('plumb')>-1) return 'Plumbing'; return 'Other'; }

  // Sets on the job: _rev, _opts, _warrOnly, _opp, _soldWork, _paidWarr, _ctFollow ('dem'|'spp'|null),
  // _kind ('dem'|'spp'|null = counted as a call run), _conv (money call), _sale.
  function classify(j){
    var d=j.detail||{}, m=j.materials||{}, est=j.estimates||[], inv=j.invoices||[];
    j._rev = m.revenue!=null ? m.revenue : (d.revenue||0);
    // Refund / credit invoices (e.g. 437269192R, -$1,000) come off the job's revenue, the way the C&T counts it.
    var pos=0, neg=0; inv.forEach(function(i){ var t=+i.total||0; if(t<0) neg+=t; else pos+=t; });
    if(neg<0 && Math.abs(j._rev-pos)<0.01) j._rev+=neg;
    j._opts = Math.max(est.length, d.estimatesCount||0);
    j._warrOnly = !d.warranty && !!j.detail && !(j._rev>0) && !d.converted && (function(){
      var codes = [];
      inv.forEach(function(i){ (i.items||[]).forEach(function(it){ if(it.code) codes.push(it.code); }); });
      if(est.some(function(e){ return e.status==='Sold' && (+e.subtotal||0)>0; })) return false;
      var warrLines = codes.filter(function(c){ return /^WARR/i.test(c); }).length, otherLines = codes.length - warrLines;
      var warrOpts = est.filter(function(e){ return /warrant/i.test(e.name||'') && !(+e.subtotal); }).length;
      return (warrLines>0 && otherLines===0) || (est.length>0 && warrOpts===est.length);
    })();
    j._opp = !NO_OPTION_EXEMPT.test(j.jobType||'') && !d.warranty && !j._warrOnly && !d.recall && !!j.detail;
    var bu=String(j.businessUnit||'');
    var ctKind = (/system c|sys ck/i.test(bu) && !/cod/i.test(bu)) ? 'spp' : (/demand/i.test(bu) || /^sewer service/i.test(bu)) ? 'dem' : null;
    j._soldWork = /sold work/i.test(j.jobType||'');
    j._paidWarr = /warranty/i.test(j.jobType||'') && !d.warranty && (j._rev||0) > 0; // a "Warranty Repair" visit that charged the customer
    j._ctFollow = ctKind && (j._soldWork || j._paidWarr) && (j._rev||0) > 0 ? ctKind : null;
    var sewer = /^sewer service/i.test(bu);
    // Sewer C&T: a follow-up's revenue counts, but it isn't counted as another money call.
    j._followMoney = !!j._ctFollow && !(OPT.sewerFollowNoMoney && sewer);
    j._kind = !j._opp ? null : ctKind;
    if(j._kind==='dem' && !(j._rev>0) && !d.converted && (OPT.zeroDemand==='none' || (OPT.zeroDemand!=='all' && j._opts===0))) j._kind = null;
    if(j._kind==='dem' && /^sewer service/i.test(bu) && !(j._rev>0) && !d.converted) j._kind = null;
    j._conv = !!d.converted;
    if(j._kind==='spp' && !j._conv && j._rev>0 && inv.some(function(i){ return (i.items||[]).some(function(it){ return (+it.price||0)>0 && it.type==='Service' && !/^R-/i.test(it.code||''); }); })) j._conv = true;
    // Sewer C&T: a Sewer Service call that collected money is a money call, even if ServiceTitan didn't mark it converted.
    if(OPT.sewerPaidIsMoney && j._kind==='dem' && sewer && !j._conv && j._rev>0) j._conv = true;
    j._sale = j._rev||0;
    return j;
  }

  // Adds one classified job into a counter {dc,dm,dr,sc,sm,sr}: calls run, money calls, revenue for Demand / System Check.
  function tally(c, j){
    if(j._kind){ var p=j._kind==='dem'?'d':'s'; c[p+'c']++; c[p+'r']+=j._sale; if(j._conv) c[p+'m']++; }
    if(j._ctFollow){ var q=j._ctFollow==='dem'?'d':'s'; if(j._followMoney) c[q+'m']++; c[q+'r']+=j._sale; }
    return c;
  }
  function emptyCounts(){ return {dc:0,dm:0,dr:0,sc:0,sm:0,sr:0}; }

  var api = { OPT:OPT, NO_OPTION_EXEMPT:NO_OPTION_EXEMPT, dept:dept, classify:classify, tally:tally, emptyCounts:emptyCounts };
  root.LPHCT = api;
  if(typeof module!=='undefined' && module.exports) module.exports = api;
})(typeof window!=='undefined' ? window : globalThis);
