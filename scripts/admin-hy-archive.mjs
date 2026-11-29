// Private immutable HY raw observations and runs. Public data APIs project only
// summary values, dates and changes; raw rows/runs never enter public exports.
export function createHyCreditArchive(database){
  const memory={snapshots:[],runs:[],state:null};
  const parse=value=>value?JSON.parse(value):null;
  return {
    async state(){return database?parse((await database.prepare('SELECT payload_json FROM hy_credit_state WHERE id=?').bind('daily').first())?.payload_json):memory.state;},
    async latest(){return database?parse((await database.prepare('SELECT payload_json FROM hy_credit_snapshots ORDER BY captured_at DESC,rowid DESC LIMIT 1').first())?.payload_json):memory.snapshots.at(-1)||null;},
    async saveState(state){if(database)await database.prepare('INSERT INTO hy_credit_state(id,payload_json,updated_at) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET payload_json=excluded.payload_json,updated_at=excluded.updated_at').bind('daily',JSON.stringify(state),state.updatedAt).run();else memory.state=structuredClone(state);},
    async save({snapshot,run,state}){
      if(database){
        const statements=[];
        if(snapshot)statements.push(database.prepare('INSERT INTO hy_credit_snapshots(capture_id,query_date,captured_at,source_date,mode,payload_json) VALUES(?,?,?,?,?,?)').bind(snapshot.captureId,snapshot.queryDate,snapshot.capturedAt,snapshot.item.date,snapshot.mode,JSON.stringify(snapshot)));
        statements.push(database.prepare('INSERT INTO hy_credit_runs(run_id,query_date,mode,status,started_at,completed_at,payload_json) VALUES(?,?,?,?,?,?,?)').bind(run.runId,run.queryDate,run.mode,run.status,run.startedAt,run.completedAt,JSON.stringify(run)));
        statements.push(database.prepare('INSERT INTO hy_credit_state(id,payload_json,updated_at) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET payload_json=excluded.payload_json,updated_at=excluded.updated_at').bind('daily',JSON.stringify(state),state.updatedAt));
        await database.batch(statements);
      }else{if(snapshot)memory.snapshots.push(structuredClone(snapshot));memory.runs.push(structuredClone(run));memory.state=structuredClone(state);}
    },
    async index(){
      if(!database){const days=new Map();for(const row of memory.snapshots){const prior=days.get(row.queryDate);days.set(row.queryDate,{queryDate:row.queryDate,lastCapturedAt:row.capturedAt,sourceDate:row.item.date,snapshotCount:(prior?.snapshotCount||0)+1});}return [...days.values()].sort((a,b)=>b.queryDate.localeCompare(a.queryDate));}
      const result=await database.prepare('SELECT s.query_date,MAX(s.captured_at) AS last_captured_at,COUNT(*) AS snapshot_count,(SELECT t.source_date FROM hy_credit_snapshots t WHERE t.query_date=s.query_date ORDER BY t.captured_at DESC,t.rowid DESC LIMIT 1) AS source_date FROM hy_credit_snapshots s GROUP BY s.query_date ORDER BY s.query_date DESC LIMIT 2000').all();
      return result.results.map(r=>({queryDate:r.query_date,lastCapturedAt:r.last_captured_at,sourceDate:r.source_date,snapshotCount:r.snapshot_count}));
    },
    async forDate(day){return database?parse((await database.prepare('SELECT payload_json FROM hy_credit_snapshots WHERE query_date=? ORDER BY captured_at DESC,rowid DESC LIMIT 1').bind(day).first())?.payload_json):memory.snapshots.filter(row=>row.queryDate===day).at(-1)||null;},
  };
}
