#!/usr/bin/env python3
"""Fix public Hub schedule formatting and surface Officials & Website in Tournament information.

Runs idempotently after patch-hub-detail-layout.py without touching any of its
idempotency anchors, so repeated deploys against live production assets stay safe.
"""
from pathlib import Path
import sys

MARKER = "// hub-schedule-info-v1"

SCHEDULE_TIME_OLD = """  function scheduleTime(value){
    const d=safeDate(value);
    if(!d)return '—';
    try{return new Intl.DateTimeFormat('en-GB',{weekday:'short',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(d);}
    catch(_){return d.toLocaleString();}
  }"""

SCHEDULE_TIME_NEW = """  // hub-schedule-info-v1
  function scheduleTime(value){
    if(value===null||value===undefined)return '—';
    const raw=String(value).trim();
    if(!raw)return '—';
    const validUtcDay=(y,m,d)=>{
      const dt=new Date(Date.UTC(y,m-1,d,12,0,0));
      return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===d?dt:null;
    };
    const fmtDateOnly=(dt)=>{
      try{return new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',weekday:'short',day:'2-digit',month:'short',year:'numeric'}).format(dt);}
      catch(_){return dt.toISOString().slice(0,10);}
    };
    // Explicit-timezone ISO timestamps (e.g. ...Z or +03:00): keep standard Date formatting
    if(/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(?::\\d{2}(?:\\.\\d+)?)?(?:Z|[+-]\\d{2}:?\\d{2})$/i.test(raw)){
      const d=safeDate(raw);
      if(!d)return raw;
      try{return new Intl.DateTimeFormat('en-GB',{weekday:'short',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(d);}
      catch(_){return d.toLocaleString();}
    }
    // Date-only or wall-clock local date + optional time (with optional suffix like Hrs / h / sati)
    let y=0,m=0,day=0,rest='';
    const isoMatch=raw.match(/^(\\d{4})[-\\/.](\\d{2})[-\\/.](\\d{2})(?:$|[T\\s]+([\\s\\S]*)$)/);
    const euroMatch=!isoMatch&&raw.match(/^(\\d{1,2})[.\\/](\\d{1,2})[.\\/](\\d{4})(?:$|[T\\s]+([\\s\\S]*)$)/);
    if(isoMatch){y=Number(isoMatch[1]);m=Number(isoMatch[2]);day=Number(isoMatch[3]);rest=String(isoMatch[4]||'').trim();}
    else if(euroMatch){day=Number(euroMatch[1]);m=Number(euroMatch[2]);y=Number(euroMatch[3]);rest=String(euroMatch[4]||'').trim();}
    if(y){
      const dt=validUtcDay(y,m,day);
      if(dt){
        if(!rest)return fmtDateOnly(dt);
        const tm=rest.match(/^([01]?\\d|2[0-3])[:.](\\d{2})(?::\\d{2})?(?=$|\\s|[A-Za-z.])/);
        if(tm){
          const hh=String(Number(tm[1])).padStart(2,'0');
          return `${fmtDateOnly(dt)}, ${hh}:${tm[2]}`;
        }
        return `${fmtDateOnly(dt)} · ${rest}`;
      }
    }
    // Time-only schedule value (e.g. 14:00, 14:00 Hrs, 16.10 sati)
    const timeOnly=raw.match(/^([01]?\\d|2[0-3])[:.](\\d{2})(?::\\d{2})?(?:\\s*[A-Za-z.]{1,8})?$/);
    if(timeOnly){
      return `${String(Number(timeOnly[1])).padStart(2,'0')}:${timeOnly[2]}`;
    }
    const fallback=safeDate(raw);
    if(fallback){
      try{return new Intl.DateTimeFormat('en-GB',{weekday:'short',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(fallback);}
      catch(_){return fallback.toLocaleString();}
    }
    return raw;
  }"""

WEBSITE_OLD = "    add('Website',data?.website||data?.url);"
WEBSITE_NEW = "    add('Website',data?.website||data?.url||data?.links?.website);"

STAFF_HELPER_ANCHOR = "  function headerExtraSections(data){"
STAFF_HELPER_NEW = """  function staffSummaryItems(data){
    const s=data?.staff&&typeof data.staff==='object'?data.staff:{};
    const pairs=[
      ['Organizer',s.organizer],
      ['Tournament director',s.director],
      ['Chief arbiter',s.chiefArbiter],
      ['Deputy chief arbiter',s.deputyArbiter||s.deputyChiefArbiter],
      ['Arbiter',s.arbiter||s.arbiters]
    ];
    return pairs.filter(([,value])=>hasValue(value)).map(([label,value])=>({label,value:String(value).trim()}));
  }

  function headerExtraSections(data){"""

REG_SECTION_OLD = "      headerInfoSection('Registration',registrationSummaryItems(data)),"
REG_SECTION_NEW = """      headerInfoSection('Officials',staffSummaryItems(data)),
      headerInfoSection('Registration',registrationSummaryItems(data)),"""

REPLACEMENTS = [
    (SCHEDULE_TIME_OLD, SCHEDULE_TIME_NEW),
    (WEBSITE_OLD, WEBSITE_NEW),
    (STAFF_HELPER_ANCHOR, STAFF_HELPER_NEW),
    (REG_SECTION_OLD, REG_SECTION_NEW),
]


def patch(source: str) -> str:
    if MARKER in source:
        for _, expected in REPLACEMENTS:
            if source.count(expected) != 1:
                raise ValueError(f"Existing schedule/info patch is incomplete or duplicated: {expected[:90]!r}")
        return source
    for old, new in REPLACEMENTS:
        if source.count(old) != 1:
            raise ValueError(f"Expected exactly one schedule/info anchor: {old[:100]!r}")
        source = source.replace(old, new, 1)
    return source


if __name__ == "__main__":
    p = Path(sys.argv[1])
    updated = patch(p.read_text(encoding="utf-8"))
    if patch(updated) != updated:
        raise SystemExit("Schedule/info patch is not idempotent")
    p.write_text(updated, encoding="utf-8")
    print("Public Hub schedule formatting and Officials info installed or updated")
