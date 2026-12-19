import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {PGlite} from '@electric-sql/pglite';
const root=path.resolve(import.meta.dirname,'..');
const db=new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create table orders(id uuid primary key default gen_random_uuid(),order_no text not null unique,
    order_date date not null,customer_name text,contact text,country text,product_line text,
    quantity integer default 1,sales_amount_rmb numeric default 100,order_status text,
    payment_status text,deposit_amount_rmb numeric,payment_currency text,rmb_payment_method text,payment_remark text,
    shipping_status text,shipping_method text,shipping_company text,tracking_no text,shipping_date date,shipping_remark text,
    is_refund_or_cancelled boolean default false,remark text,
    created_at timestamptz default now(),updated_at timestamptz default now());
  create function set_updated_at() returns trigger language plpgsql as $$begin new.updated_at:=now();return new;end$$;
  create trigger set_orders_updated_at before update on orders for each row execute function set_updated_at();
  create table order_items(id uuid primary key default gen_random_uuid(),order_id uuid references orders(id) on delete cascade,
    product_line text,quantity integer,sales_amount_rmb numeric,sort_order integer);
  create table trade_documents(id uuid primary key default gen_random_uuid(),order_id uuid references orders(id) on delete set null,data jsonb);
  grant all on orders,order_items to service_role;
  insert into orders(order_no,order_date,customer_name,created_at,updated_at) values
    ('ROVON-20261010-010001','2026-10-10','TEST Latest','2026-10-10','2026-10-10'),
    ('IMPORT-20260901-0002','2026-10-01','TEST Imported','2026-10-02','2026-10-02'),
    ('CONTRACT-TEST','2026-10-01','TEST Contract','2026-10-01','2026-10-01'),
    ('ROVON-20260917-010001','2026-09-17','TEST Previous','2026-09-17','2026-09-17'),
    ('IMPORT-20250601-0002','2025-06-01','TEST Historic','2025-06-01','2025-06-01');
  insert into order_items(order_id,product_line,quantity,sales_amount_rmb,sort_order)
    select id,'女包',1,100,0 from orders;
  insert into trade_documents(order_id,data) select id,'{"test":"original PDF snapshot"}' from orders limit 1;
`);
const before=(await db.query('select id,to_jsonb(o)-\'order_no\' as data from orders o order by id')).rows;
const itemBefore=(await db.query('select * from order_items order by id')).rows;
const documentsBefore=(await db.query('select * from trade_documents order by id')).rows;
const preparation=await fs.readFile(path.join(root,'supabase/migrations/20261012102757_monthly_order_numbers.sql'),'utf8');
await db.exec(preparation);
assert.deepEqual((await db.query('select id,to_jsonb(o)-\'order_no\'-\'legacy_order_no\' as data from orders o order by id')).rows,before,'preparation does not change business data or existing numbers');
await db.exec('begin;');
const staged=(await db.query("insert into orders(order_date,order_no) values('2026-10-12',null) returning order_no")).rows[0];
assert.match(staged.order_no,/^ROVON-20261012-\d{6}$/,'blank-number create works before activation');
await db.exec('rollback;');
const migration=await fs.readFile(path.join(root,'supabase/migrations/20261012104117_activate_monthly_order_numbers.sql'),'utf8');
await db.exec(migration);
const after=(await db.query('select id,to_jsonb(o)-\'order_no\'-\'legacy_order_no\' as data from orders o order by id')).rows;
assert.deepEqual(after,before,'historical conversion must preserve every business field and timestamp');
assert.deepEqual((await db.query('select * from order_items order by id')).rows,itemBefore);
assert.deepEqual((await db.query('select * from trade_documents order by id')).rows,documentsBefore);
const numbers=(await db.query('select order_no,legacy_order_no from orders order by order_date,created_at,id')).rows;
assert.deepEqual(numbers.map(x=>x.order_no),['R2506-001','R2609-001','R2610-001','R2610-002','R2610-003']);
assert.equal((await db.query('select count(*)::int as n from order_number_aliases')).rows[0].n,10);
await db.exec(migration);
assert.deepEqual((await db.query('select order_no,legacy_order_no from orders order by order_date,created_at,id')).rows,numbers,'migration is repeatable without renumbering');
const insert=async(date,no=null)=> (await db.query('insert into orders(order_date,order_no,customer_name) values($1,$2,$3) returning *',[date,no,'TEST synthetic'])).rows[0];
const next=await insert('2026-10-12'); assert.equal(next.order_no,'R2610-004');
const nov=await insert('2026-11-01'); assert.equal(nov.order_no,'R2611-001');
assert.equal((await insert('2027-01-01')).order_no,'R2701-001');
assert.equal((await insert('2025-06-12')).order_no,'R2506-002','backdated orders continue their own month');
await db.query('update orders set order_date=$1,order_no=null where id=$2',['2026-11-15',next.id]);
assert.equal((await db.query('select order_no from orders where id=$1',[next.id])).rows[0].order_no,'R2610-004');
const old=(await db.query("select * from orders where legacy_order_no='ROVON-20261010-010001'")).rows[0];
await db.query('update orders set order_no=$1,quantity=17 where id=$2',[old.legacy_order_no,old.id]);
assert.equal((await db.query('select order_no from orders where id=$1',[old.id])).rows[0].order_no,'R2610-003','stale editors preserve canonical number');
const upserted=(await db.query(`insert into orders(order_no,order_date,customer_name,quantity)
 values($1,$2,$3,$4) on conflict(order_no) do update set quantity=excluded.quantity returning id,order_no`,
 [old.legacy_order_no,old.order_date,'TEST stale CSV',18])).rows[0];
assert.equal(upserted.id,old.id); assert.equal(upserted.order_no,'R2610-003');
assert.equal((await db.query('select count(*)::int n from orders')).rows[0].n,9,'old CSV cannot create a duplicate');
await db.query('update orders set is_refund_or_cancelled=true where id=$1',[nov.id]);
assert.equal((await insert('2026-11-02')).order_no,'R2611-002');
await db.query('delete from orders where id=$1',[nov.id]);
assert.equal((await insert('2026-11-03')).order_no,'R2611-003','deleted/cancelled identifiers are not reused');
await assert.rejects(insert('2026-11-04','R2611-001'),/订单编号已被使用/);
await insert('2026-12-01','R2612-998');
assert.equal((await insert('2026-12-02')).order_no,'R2612-999');
assert.equal((await insert('2026-12-03')).order_no,'R2612-1000','1000 must not truncate to 100');
assert.equal((await insert('2026-12-04')).order_no,'R2612-1001');
const explicit=await insert('2026-10-12','CUSTOM-TEST-NEW');assert.equal(explicit.order_no,'CUSTOM-TEST-NEW');
await db.query('update orders set order_no=$1 where id=$2',['CUSTOM-TEST-RENAMED',explicit.id]);
const oldCustom=(await db.query("select * from resolve_order_numbers(array['CUSTOM-TEST-NEW'])")).rows[0];
assert.equal(oldCustom.order_id,explicit.id);assert.equal(oldCustom.order_no,'CUSTOM-TEST-RENAMED');
await assert.rejects(db.query('update orders set order_no=$1 where id=$2',['R2610-003',explicit.id]),/订单编号已被使用/);
const concurrent=await Promise.all(Array.from({length:30},()=>insert('2027-02-01')));
assert.equal(new Set(concurrent.map(x=>x.order_no)).size,30);
assert.deepEqual(concurrent.map(x=>x.order_no).sort(),Array.from({length:30},(_,i)=>'R2702-'+String(i+1).padStart(3,'0')));
const permissions=(await db.query("select has_function_privilege('anon','allocate_order_number(date)','execute') as anon,has_function_privilege('authenticated','resolve_order_numbers(text[])','execute') as authenticated,has_function_privilege('service_role','resolve_order_numbers(text[])','execute') as service")).rows[0];
assert.deepEqual(permissions,{anon:false,authenticated:false,service:true});
await db.exec('set role service_role;');assert.equal((await insert('2027-03-01')).order_no,'R2703-001');await db.exec('reset role;');
console.log('PASS database: historical business/IDs/timestamps/linked items/documents, month/year rollover, backfill, fixed edits, old-client upserts, non-reuse, 999/1000, explicit numbers, aliases, 30 queued concurrent inserts, service-only privileges.');

// Execute the real import actions against the same isolated database.
const cache=new Map();let refreshes=0,previewAuthenticated=true,previewReadError=false;
const sampleCatalog = { productId: 'a0c617ad-c8df-4ae5-bffe-42b05eacae58', suffix: 2, orderCode: '4001-2', catalogSku: 'CW-4001', title: 'Test bag', specification: 'Large', category: '胸腰包', categoryEnglish: 'Chest bag', referenceCny: 52 };
let latestCatalog = sampleCatalog;
const client={
 rpc:async(name,args)=>{try {
   // This isolated schema contains the inner order RPC only. The full wrapper runs in test:p3-loop.
   if(name==='save_order_with_catalog_items' || name==='save_order_workspace') {
     const result=await db.query('select public.save_order_with_catalog_items($1,$2,$3,$4) as record',[args.p_order_id,args.p_expected_at,args.p_order,args.p_items]);
     return {data:result.rows[0].record,error:null};
   }
   return{data:(await db.query('select * from '+name+'($1)',[args.p_numbers])).rows,error:null};
 }catch(e){return{data:null,error:{message:e.message,code:e.code}};}},
 from(table){let mode,records,ids,column='order_id',single=false,catalogOnly=false;const builder={
  upsert(value){mode='upsert';records=value;return builder;},
  insert(value){mode='insert';records=Array.isArray(value)?value:[value];return builder;},
  update(value){mode='update';records=[value];return builder;},
  delete(){mode='delete';return builder;},
  in(key,value){column=key;ids=value;return builder;},
  eq(key,value){column=key;ids=[value];return builder;},
  select(){return builder;},
  not(){catalogOnly=true;return builder;},
  limit(){return builder;},
  single(){single=true;return builder;},
  maybeSingle(){single=true;return builder;},
  async then(resolve){try{
   if(!mode){
    if(previewReadError)throw new Error('TEST read failure');
    const arrayType=table==='order_items'?'uuid':'text';
    const result=(await db.query('select * from '+table+' where '+column+'=any($1::'+arrayType+'[])'+(catalogOnly?' and catalog_snapshot is not null limit 1':''),[ids])).rows;
    return resolve({data:single?result[0]??null:result,error:null});
   }
   if(mode==='delete'){await db.query('delete from '+table+' where '+column+'=any($1::uuid[])',[ids]);return resolve({data:null,error:null});}
   if(mode==='update'){const record=records[0],keys=Object.keys(record);await db.query('update '+table+' set '+keys.map((k,i)=>k+'=$'+(i+1)).join(',')+' where '+column+'=any($'+(keys.length+1)+'::uuid[])',[...keys.map(k=>record[k]),ids]);return resolve({data:null,error:null});}
   const result=[];
   for(const record of records){const keys=Object.keys(record);const columns=keys.join(',');const values=keys.map(k=>record[k]);const placeholders=keys.map((_,i)=>'$'+(i+1)).join(',');const conflict=mode==='upsert'?' on conflict(order_no) do update set '+keys.map(k=>k+'=excluded.'+k).join(','):'';result.push(...(await db.query('insert into '+table+'('+columns+') values('+placeholders+')'+conflict+' returning *',values)).rows);}
   return resolve({data:single?result[0]:result,error:null});
  }catch(e){return resolve({data:null,error:{message:e.message,code:e.code}});}}
 };return builder;}
};
function load(relative){if(cache.has(relative))return cache.get(relative);const exports={};cache.set(relative,exports);let output=ts.transpileModule(requireSource(relative),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
 const localRequire=id=>id==='next/cache'?{revalidatePath:()=>{}}:id==='next/navigation'?{redirect:url=>{throw new Error('REDIRECT:'+url);}}:id==='@/lib/auth'?{requireUser:async()=>{if(!previewAuthenticated)throw new Error('REDIRECT:/login');return{id:'TEST user'};}}:id==='@/lib/customers'?{refreshCustomersFromOrders:async()=>{refreshes++;}}:id==='@/lib/supabase/admin'?{getSupabaseAdminClient:()=>client}:id==='@/lib/catalog/sales-selection-server'?{orderProductLineOptions:async()=>({factory:['胸腰包'],clearance:['女包']}),catalogSnapshots:async(choices,previous)=>choices.map((choice,index)=>{if(!choice)return null;if(previous[index]?.suffix===choice.suffix&&previous[index]?.productId===choice.productId)return previous[index];if(latestCatalog?.suffix===choice.suffix&&latestCatalog?.productId===choice.productId)return latestCatalog;throw new Error('SKU unavailable');})}:id.startsWith('@/')?load('src/'+id.slice(2)+'.ts'):{};
 new Function('require','exports',output)(localRequire,exports);return exports;}
const sources=new Map();for(const relative of ['src/app/(admin)/orders/import/actions.ts','src/lib/order-numbers.ts','src/lib/imports.ts','src/lib/csv.ts','src/lib/payment.ts','src/lib/shipping.ts','src/lib/countries.ts','src/lib/country-detection.ts'])sources.set(relative,await fs.readFile(path.join(root,relative),'utf8'));
function requireSource(relative){return sources.get(relative)??readFileSync(path.join(root,relative),'utf8');}
const actions=load('src/app/(admin)/orders/import/actions.ts');
const batchResolved=await load('src/lib/order-numbers.ts').resolveOrderNumbers(client,[...Array.from({length:1020},(_,i)=>'UNKNOWN-'+i),old.legacy_order_no,old.order_no]);
assert.equal(batchResolved.size,2,'batching resolves identifiers beyond the REST row limit');
const row={rowNumber:2,order_no:old.legacy_order_no,order_date:'2026-10-10',customer_name:'TEST original customer',contact:'TEST contact',country:'TEST country',product_line:'女包',quantity:23,sales_amount_rmb:230,remark:'TEST import',shipping_status:'未发货',shipping_method:'快运',shipping_company:'TEST company',tracking_no:'TEST tracking',shipping_date:null,shipping_remark:null,payment_currency:'RMB',rmb_payment_method:'微信',payment_remark:null,contactWarning:null,errors:[]};
const form=rows=>{const value=new FormData();value.set('rows',JSON.stringify(rows));return value;};
assert.deepEqual((await actions.getOrderImportPreviewAction([old.legacy_order_no,old.order_no,'UNKNOWN'])).existingOrderNos.sort(),[old.legacy_order_no,old.order_no].sort());
const totalBefore=(await db.query('select count(*)::int n from orders')).rows[0].n;
const imported=await actions.importOrdersAction(null,form([row]));assert.equal(imported.ok,true,imported.message);
assert.equal((await db.query('select count(*)::int n from orders')).rows[0].n,totalBefore);
const importedItems=(await db.query('select * from order_items where order_id=$1',[old.id])).rows;assert.equal(importedItems.length,1);assert.equal(importedItems[0].quantity,23);assert.equal(Number(importedItems[0].sales_amount_rmb),230);
const missingNumber={...row,order_no:'IMPORT-20261012-0900'};
assert.equal((await actions.importOrdersAction(null,form([missingNumber]))).ok,true);
const generatedImported=(await db.query("select * from orders where legacy_order_no='IMPORT-20261012-0900'")).rows[0];assert.match(generatedImported.order_no,/^R2610-\d{3}$/);assert.equal((await db.query('select count(*)::int n from order_items where order_id=$1',[generatedImported.id])).rows[0].n,1);
assert.equal((await actions.importOrdersAction(null,form([missingNumber]))).ok,true,'reimport of generated import key updates the same order');
const duplicate=await actions.importOrdersAction(null,form([row,{...row,order_no:old.order_no}]));assert.equal(duplicate.ok,false);assert.match(duplicate.message,/同一订单出现多次/);
assert.equal(refreshes,3);
console.log('PASS actual import actions: preview identifies both old/new keys; old CSV updates original ID/items; numberless import generates short number and can be reimported; mixed aliases are rejected before writes.');
await db.exec(await fs.readFile(path.join(root,'supabase/migrations/20261211082907_save_catalog_order_lines.sql'),'utf8'));
const saveActions=load('src/app/(admin)/orders/actions.ts');
await db.exec(await fs.readFile(path.join(root,'supabase/migrations/20261219003158_order_line_pricing_and_source.sql'),'utf8'));
const orderForm=()=>{const f=new FormData();for(const [key,value] of Object.entries({order_no:'',order_date:'2026-10-12',customer_name:'TEST create action',contact:'TEST WhatsApp',country:'TEST country',item_business_line:'clearance',item_catalog_choice:'',item_id:'',item_manual_code:'',item_description:'',item_unit_price_rmb:'',item_product_line:'女包',item_quantity:'11',item_sales_amount_rmb:'220',payment_status:'定金',deposit_amount_rmb:'50',payment_currency:'RMB',rmb_payment_method:'微信',payment_remark:'TEST payment',shipping_status:'未发货',shipping_method:'快运',shipping_company:'TEST company',tracking_no:'TEST tracking',shipping_date:'2026-10-15',shipping_remark:'TEST ready info',remark:'TEST remark',after_save:'orders'}))f.set(key,value);return f;};
await assert.rejects(saveActions.createOrderAction({error:null},orderForm()),/REDIRECT:\/orders\?saved=1/);
const created=(await db.query("select * from orders where customer_name='TEST create action'")).rows[0];
assert.match(created.order_no,/^R2610-\d{3}$/);assert.equal(created.shipping_status,'未发货');assert.equal(created.tracking_no,'TEST tracking');assert.equal(Number(created.deposit_amount_rmb),50);
assert.equal((await db.query('select quantity from order_items where order_id=$1',[created.id])).rows[0].quantity,11);
const editForm=orderForm();editForm.set("order_updated_at",(await db.query("select updated_at::text v from orders where id=$1",[created.id])).rows[0].v);editForm.set('order_date','2026-11-12');
await assert.rejects(saveActions.updateOrderAction(created.id,{error:null},editForm),/REDIRECT:.*saved=1/);
const edited=(await db.query('select * from orders where id=$1',[created.id])).rows[0];
assert.equal(edited.order_no,created.order_no);assert.equal(edited.order_date.toISOString().slice(0,10),'2026-11-12');assert.equal(edited.shipping_status,'未发货');assert.equal(edited.tracking_no,'TEST tracking');
const previews=load('src/app/(admin)/orders/number-preview-action.ts');
const snapshot=async()=>({counters:(await db.query('select * from order_number_counters order by period')).rows,aliases:(await db.query('select * from order_number_aliases order by order_no')).rows,orders:(await db.query('select * from orders order by id')).rows});
const previewBefore=await snapshot();
const firstPreview=await previews.getOrderNumberPreviewAction('2026-10-13');
assert.match(firstPreview.orderNo,/^R2610-\d{3,}$/);
assert.deepEqual(await previews.getOrderNumberPreviewAction('2026-10-14'),firstPreview,'same month shares preview');
assert.equal((await previews.getOrderNumberPreviewAction('2028-11-01')).orderNo,'R2811-001');
assert.equal((await previews.getOrderNumberPreviewAction('2028-01-01')).orderNo,'R2801-001');
assert.match((await previews.getOrderNumberPreviewAction('2025-06-12')).orderNo,/^R2506-/);
for(const invalid of ['', 'bad', '2026-02-30', '2026-13-01'])assert.equal((await previews.getOrderNumberPreviewAction(invalid)).orderNo,null);
previewReadError=true;
assert.equal((await previews.getOrderNumberPreviewAction('2026-10-13')).orderNo,null,'read failure permits save-time allocation');
previewReadError=false;
previewAuthenticated=false;
await assert.rejects(previews.getOrderNumberPreviewAction('2026-10-13'),/REDIRECT:\/login/);
previewAuthenticated=true;
assert.deepEqual(await snapshot(),previewBefore,'opening, revisiting, changing dates and failed/unauthenticated previews never write or consume a number');

// Two forms may display the same estimate; only the database chooses their final numbers.
const secondPreview=await previews.getOrderNumberPreviewAction('2026-10-13');
assert.deepEqual(firstPreview,secondPreview);
const redirects=[];
for(let i=0;i<2;i++){
 const f=orderForm();f.set('customer_name','TEST preview tab '+i);f.set('order_date','2026-10-13');f.set('after_save',i?'new':'orders');
 try{await saveActions.createOrderAction({error:null},f);}catch(error){assert.match(error.message,/REDIRECT:.*savedOrderNo=/);redirects.push(error.message);}
}
const tabOrders=(await db.query("select * from orders where customer_name like 'TEST preview tab %' order by customer_name")).rows;
assert.equal(tabOrders[0].order_no,firstPreview.orderNo);
assert.notEqual(tabOrders[0].order_no,tabOrders[1].order_no);
tabOrders.forEach((o,i)=>assert.ok(redirects[i].includes('savedOrderNo='+encodeURIComponent(o.order_no)),'success message must show actual saved number'));
const continuePreview=await previews.getOrderNumberPreviewAction('2026-10-13');
assert.notEqual(continuePreview.orderNo,tabOrders[1].order_no);
const manual=orderForm();manual.set('order_no','CUSTOM-PREVIEW-TEST');manual.set('customer_name','TEST manual preview');
await assert.rejects(saveActions.createOrderAction({error:null},manual),/savedOrderNo=CUSTOM-PREVIEW-TEST/);
assert.equal((await db.query("select order_no from orders where customer_name='TEST manual preview'")).rows[0].order_no,'CUSTOM-PREVIEW-TEST');
await db.query("insert into order_number_counters(period,last_value) values('2912',999)");
assert.equal((await previews.getOrderNumberPreviewAction('2029-12-01')).orderNo,'R2912-1000');
await db.query("insert into order_number_aliases(order_no,order_id) values('R2911-001',null)");
const reservedBefore=await snapshot();
assert.equal((await previews.getOrderNumberPreviewAction('2029-11-01')).orderNo,'R2911-002','deleted/reserved aliases are skipped without consuming numbers');
assert.deepEqual(await snapshot(),reservedBefore);
console.log('PASS actual create/edit and preview actions: read-only authenticated previews, invalid dates/read failures, month/year/backfill, 999/1000, reserved aliases, two identical estimates save as distinct final numbers, actual-number success messages, manual numbers and save-and-continue; original items/payment/pre-entered shipment data remain intact.');


const itemSavePrivileges=(await db.query("select has_function_privilege('anon','public.save_order_with_catalog_items(uuid,timestamptz,jsonb,jsonb)','EXECUTE') anon,has_function_privilege('authenticated','public.save_order_with_catalog_items(uuid,timestamptz,jsonb,jsonb)','EXECUTE') authenticated,has_function_privilege('service_role','public.save_order_with_catalog_items(uuid,timestamptz,jsonb,jsonb)','EXECUTE') service")).rows[0];
assert.deepEqual(itemSavePrivileges,{anon:false,authenticated:false,service:true});
const skuForm=orderForm();
skuForm.set('customer_name','TEST link catalog');
skuForm.set('item_catalog_choice',JSON.stringify({productId:sampleCatalog.productId,suffix:2}));
await assert.rejects(saveActions.createOrderAction({error:null},skuForm),/REDIRECT:.*saved=1/);
const linked=(await db.query("select *,updated_at::text as exact_version from orders where customer_name='TEST link catalog'")).rows[0];
const firstLine=(await db.query('select * from order_items where order_id=$1',[linked.id])).rows[0];
assert.deepEqual(firstLine.catalog_snapshot,sampleCatalog);
assert.equal(firstLine.product_line, '胸腰包', 'source data overrides any client-supplied category');
assert.equal(linked.product_line, '胸腰包');
assert.equal(firstLine.business_line, 'factory');
const mixed=orderForm();
mixed.set('customer_name','TEST mixed lines');
mixed.set('item_manual_code','SAMPLE-1');
mixed.set('item_description','客户来样');
mixed.set('item_quantity','3');
mixed.set('item_sales_amount_rmb','100');
for (const [key,value] of Object.entries({item_product_line:'胸腰包',item_business_line:'factory',item_catalog_choice:skuForm.get('item_catalog_choice'),item_id:'',item_manual_code:'',item_description:'',item_quantity:'7',item_unit_price_rmb:'12.35',item_sales_amount_rmb:'86.45'})) mixed.append(key,value);
await assert.rejects(saveActions.createOrderAction({error:null},mixed),/REDIRECT:.*saved=1/);
const sampleLines=(await db.query("select i.*, o.product_line as header, o.sales_amount_rmb as sales from orders o join order_items i on o.id=i.order_id where customer_name='TEST mixed lines' order by sort_order")).rows;
assert.equal(sampleLines[0].header,'混合');
assert.equal(Number(sampleLines[0].sales),186.45);
assert.equal(sampleLines[0].manual_code,'SAMPLE-1');
assert.equal(sampleLines[0].item_description,'客户来样');
assert.equal(sampleLines[0].unit_price_rmb,null);
assert.equal(Number(sampleLines[1].unit_price_rmb),12.35);
assert.equal(sampleLines[1].catalog_snapshot.referenceCny,52);
for(const [key,value] of [['item_product_line','混合'],['item_product_line','其他'],['item_product_line','书包'],['item_unit_price_rmb','99'],['item_quantity','0'],['item_quantity','1.5'],['pending_item_search','1001']]) {
  const invalid=orderForm();invalid.set(key,value);
  assert.ok((await saveActions.createOrderAction({error:null},invalid)).error, key+' '+value);
}
const search = load('src/lib/catalog/catalog-search.ts').catalogMatches;
const bagOptions = [{...sampleCatalog,previousSku:'OLD-2'}, {...sampleCatalog,previousSku:'',suffix:1,orderCode:'4001-1'}, {...sampleCatalog,previousSku:'',catalogSku:'ROVON-028',orderCode:'ROVON-028',suffix:0}];
assert.equal(search(bagOptions,'CW-4001').rows.length,2);
assert.deepEqual(search(bagOptions,'4001-1, ROVON-028 4001-1').rows.map(r=>r.orderCode),['4001-1','ROVON-028']);
assert.deepEqual(search(bagOptions,'CW4001-2、BAD').missing,['bad']);
assert.deepEqual(search(bagOptions,'CW-4001 ROVON-028').ambiguous,['cw-4001']);
assert.equal(Number(linked.sales_amount_rmb),220,'reference price must not overwrite the deal');
latestCatalog=null;
skuForm.set('item_id',firstLine.id);
skuForm.set('order_updated_at',linked.exact_version);
skuForm.set('item_sales_amount_rmb','195');
await assert.rejects(saveActions.updateOrderAction(linked.id,{error:null},skuForm),/REDIRECT:.*saved=1/);
assert.match((await saveActions.updateOrderAction(linked.id,{error:null},skuForm)).error,/订单已在其他页面更新/);
const editedLink=(await db.query('select * from order_items where order_id=$1',[linked.id])).rows[0];
assert.equal(editedLink.id,firstLine.id);
assert.deepEqual(editedLink.catalog_snapshot,sampleCatalog,'existing snapshots survive a retired SKU');
assert.equal(Number(editedLink.sales_amount_rmb),195);
const csvAttempt=await actions.importOrdersAction(null,form([{...row,order_no:linked.order_no}]));
assert.equal(csvAttempt.ok,false);
assert.match(csvAttempt.message,/已关联货号/);
await assert.rejects(db.query('update public.orders set quantity=0 where id=$1',[linked.id]),/已关联货号/);
await assert.rejects(db.query('delete from public.order_items where id=$1',[firstLine.id]),/包含货号/);
const atomicBefore=await snapshot();
const failed=await client.rpc('save_order_with_catalog_items',{p_order_id:null,p_expected_at:null,p_order:{...linked,order_no:null},p_items:[{product_line:'女包',quantity:1,sales_amount_rmb:15,sort_order:0,catalog_snapshot:{invalid:1}}]});
assert.ok(failed.error);
assert.deepEqual(await snapshot(),atomicBefore,'a failed line save cannot commit the order or consume its number');
console.log('PASS catalog sale: atomic order and items, preserved link/quote after retirement, stale-edit and CSV guards, unchanged negotiated amount');
await db.close();
