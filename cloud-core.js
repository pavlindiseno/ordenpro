/* Comparación de registros sin depender del orden de las propiedades JSON. */
(function (root) {
  const names = ['orders', 'quotes', 'invoices'];
  const canonical = value => Array.isArray(value) ? value.map(canonical) :
    value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])])) : value;
  const equal = (a,b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
  const key = id => String(id);
  function index(records) {
    const map = new Map();
    for (const record of records) {
      if (!record || record.id == null || !key(record.id) || map.has(key(record.id))) throw new Error('Hay registros sin identificador o duplicados.');
      map.set(key(record.id), record);
    }
    return map;
  }
  function diff(local, baseline) {
    const changes = [];
    for (const name of names) {
      const current = index(local[name]);
      const previous = new Map((baseline['ordenpro_'+name] || []).map(r => [r.id,r]));
      for (const [id, data] of current) {
        const old = previous.get(id);
        if (!old || old.deleted_at || !equal(data, old.data)) changes.push({table:'ordenpro_'+name,id,data,version:old ? old.version : null,deleted:false});
      }
      for (const [id,old] of previous) if (!old.deleted_at && !current.has(id)) changes.push({table:'ordenpro_'+name,id,data:old.data,version:old.version,deleted:true});
    }
    return changes;
  }
  // Combina ediciones de campos distintos sin elegir entre dos valores incompatibles.
  function rebaseChanges(changes, baseline, delta, choices=[]) {
    return changes.flatMap(change=>{
      const remote=delta[change.table].find(row=>row.id===change.id);
      if(!remote) return [change];
      if(change.deleted && remote.deleted_at) return [];
      if(!change.deleted && !remote.deleted_at && equal(change.data,remote.data)) return [];
      const before=baseline[change.table].find(row=>row.id===change.id);
      const choose=(field,local,cloud)=>{
        const detail={table:change.table,id:change.id,field,local,cloud,version:remote.version,
          label:change.data?.orderNum || remote.data?.orderNum || change.id,
          title:change.data?.workName || remote.data?.workName || ''};
        const choice=choices.find(entry=>equal(entry.detail,detail));
        if(choice) return choice.side;
        throw Object.assign(new Error('Elige qué valor conservar para continuar.'),{code:'40001',detail});
      };
      if(!before || before.deleted_at || remote.deleted_at || change.deleted) {
        const side=choose(null,change.deleted ? null : change.data,remote.deleted_at ? null : remote.data);
        return side==='local' ? [{...change,version:remote.version}] : [];
      }
      const merged=new Map(Object.entries(remote.data));
      const fields=new Set([...Object.keys(before.data),...Object.keys(change.data)]);
      for(const field of fields) {
        const original=before.data[field], local=change.data[field], other=remote.data[field];
        if(equal(original,local)) continue;
        if(!equal(original,other) && !equal(local,other) && choose(field,local,other)==='cloud') continue;
        if(Object.prototype.hasOwnProperty.call(change.data,field)) merged.set(field,local);
        else merged.delete(field);
      }
      const data=Object.fromEntries(merged);
      return equal(data,remote.data) ? [] : [{...change,data,version:remote.version}];
    });
  }
  function unpack(remote) {
    return Object.fromEntries(names.map(name => [name,(remote['ordenpro_'+name] || []).filter(r=>!r.deleted_at).map(r=>JSON.parse(JSON.stringify(r.data)))]));
  }
  // Mantiene ediciones que el usuario haya hecho mientras la petición viajaba.
  function reconcile(sent, current, remote) {
    const result = unpack(remote);
    for (const name of names) {
      const before=index(sent[name]), now=index(current[name]), merged=index(result[name]);
      for(const [id,data] of now) if(!before.has(id) || !equal(data,before.get(id))) merged.set(id,data);
      for(const id of before.keys()) if(!now.has(id)) merged.delete(id);
      result[name]=[...merged.values()];
    }
    return result;
  }
  root.OrdenProCloudCore={names,equal,index,diff,rebaseChanges,unpack,reconcile};
})(typeof window === 'undefined' ? globalThis : window);
