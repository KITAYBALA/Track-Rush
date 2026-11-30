'use strict';
const { DatabaseSync } = require('node:sqlite');
const yieldToRequests=()=>new Promise(resolve=>setImmediate(resolve));

class Statement {
  constructor(database, sql, values=[]) { this.database=database; this.sql=sql; this.values=values; }
  bind(...values) {
    return new Statement(this.database,this.sql,values.map(value=>{
      if (value === null || ['number','string'].includes(typeof value)) return value;
      if (typeof value === 'boolean') return Number(value);
      if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return Buffer.from(value.buffer||value,value.byteOffset||0,value.byteLength);
      throw Error('D1_TYPE_ERROR: unsupported bound value');
    }));
  }
  async all(){await this.database.beforeQuery();return this.database.execute(this);}
  async run(){return this.all();}
  async first(column){
    await this.database.beforeQuery();const record=this.database.execute(this,true).results[0];
    if (!record) return null;
    if (column===undefined) return record;
    if (!Object.hasOwn(record,column)) throw Error('D1_ERROR: missing column '+column);
    return record[column];
  }
}

class LocalD1 {
  constructor(file, schema) {
    this.sqlite=new DatabaseSync(file);
    this.sqlite.exec('PRAGMA foreign_keys=ON;');
    const initialized=this.sqlite.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'");
    if(!initialized.get().n)this.sqlite.exec(schema);
    initialized.close?.();
    this.beforeQuery=yieldToRequests;
  }
  prepare(sql) { return new Statement(this,sql); }
  execute(query, firstOnly=false){
    const s=this.sqlite.prepare(query.sql);
    let changed=0, lastId=0, results=[];
    try {
      if (s.columns().length) {
        if (firstOnly) {const row=s.get(...query.values);if(row)results.push({...row});}
        else results=s.all(...query.values).map(row=>({...row}));
        if (/^\s*(INSERT|DELETE|UPDATE|REPLACE)/i.test(query.sql)) {
          const meta=this.sqlite.prepare('SELECT changes() n, last_insert_rowid() id').get();
          changed=meta.n;lastId=meta.id;
        }
      } else {
        const meta=s.run(...query.values);changed=Number(meta.changes);lastId=Number(meta.lastInsertRowid);
      }
      return {success:true,results,meta:{changes:changed,last_row_id:lastId,changed_db:changed>0,
        rows_read:results.length,rows_written:changed,duration:0}};
    } catch (e) {
      throw new Error('D1_ERROR: '+e.message,{cause:e});
    } finally {s.close?.();}
  }
  async batch(queries) {
    await this.beforeQuery();
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const results=queries.map(q=>this.execute(q));this.sqlite.exec('COMMIT');return results;
    } catch(e) {this.sqlite.exec('ROLLBACK');throw e;}
  }
  close(){this.sqlite.close();}
}
module.exports={LocalD1};
