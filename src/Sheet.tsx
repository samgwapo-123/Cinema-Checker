import {useEffect,useRef,useState} from 'react'
import {createUniver, LocaleType, type ICellData, type IStyleData} from '@univerjs/presets'
import {UniverSheetsCorePreset} from '@univerjs/preset-sheets-core'
import en from '@univerjs/preset-sheets-core/locales/en-US'
import '@univerjs/preset-sheets-core/lib/index.css'
import type { Movie,Report } from './domain.ts'
import {columns,makeWeek,readCounts,type Grid,type Quantities} from './workbook.ts'

type Props={movie:Movie,reports:Report[],onReview:(draft:Partial<Report>)=>void}
const styles:Record<string,IStyleData>={
  plain:{}, heading:{bl:1}, center:{ht:2}, day:{fs:16,cl:{rgb:'#ff0000'}},
  input:{bg:{rgb:'#d6f8de'},bl:1},summary:{bg:{rgb:'#c1e4f5'}},
  total:{bd:{b:{s:1,cl:{rgb:'#000000'}}}}
}

function toUniver(grid:Grid){
  const data:Record<number,Record<number,ICellData>>={}
  for(const [ref,c] of Object.entries(grid)){
    const row=Number(ref.slice(1))-1
    data[row]??={}
    data[row][ref.charCodeAt(0)-65]={
      ...(c.formula?{f:'='+c.formula}:{v:c.value??null}),
      s:{ff:'Aptos Narrow',fs:11,...styles[c.style],...(c.money?{n:{pattern:'#,##0.00'}}:{})}
    }
  }
  return data
}

function mount(container:HTMLDivElement,grid:Grid,row:number,changed:()=>void){
  const {univer,univerAPI}=createUniver({
    locale:LocaleType.EN_US,locales:{[LocaleType.EN_US]:en},
    presets:[UniverSheetsCorePreset({container,header:false,footer:false,contextMenu:false,formulaBar:false,disableAutoFocus:true})]
  })
  const book=univerAPI.createWorkbook({
    name:'Cinema Checker',sheetOrder:['week'],sheets:{week:{
      id:'week',name:'Week',rowCount:68,columnCount:columns.length,defaultRowHeight:28,
      columnData:columns.map(w=>({w:Math.round(w*8)})),cellData:toUniver(grid)
    }}
  })
  const sheet=book.getActiveSheet()
  const range=sheet.getRange('C'+row+':C'+(row+2))
  let disposed=false
  async function protect(){
    const locked=['A1:B68','D1:J68','C1:C'+(row-1),'C'+(row+3)+':C68']
    const rules=await sheet.getWorksheetPermission().protectRanges(
      locked.map(ref=>({ranges:[sheet.getRange(ref)],options:{name:'Read only '+ref}})))
    if(disposed)return
    await Promise.all(rules.map(r=>r.setPoint(univerAPI.Enum.RangePermissionPoint.Edit,false)))
    if(disposed)return
    sheet.setActiveRange(sheet.getRange('C'+row))
    sheet.scrollToCell(row-2,0)
    univerAPI.addEvent(univerAPI.Event.SheetValueChanged,changed)
  }
  return {
    protect,dispose(){disposed=true;univer.dispose()},
    undo:()=>book.undo(),redo:()=>book.redo(),
    async read(){
      await book.endEditingAsync(true)
      if(range.getFormulas().flat().some(Boolean))throw Error('Use ticket counts instead of formulas.')
      return readCounts(range.getValues().flat())
    }
  }
}

export default function Sheet({movie,reports,onReview}:Props){
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila'}).format(new Date())
  const [date,setDate]=useState(reports.at(-1)?.date??(movie.end_date&&movie.end_date<today?movie.end_date:movie.start_date>today?movie.start_date:today))
  const current=reports.find(r=>r.date===date)
  const [imported,setImported]=useState<Quantities>()
  const [dirty,setDirty]=useState(false)
  const [ready,setReady]=useState(false)
  const [error,setError]=useState('')
  const host=useRef<HTMLDivElement>(null)
  const api=useRef<ReturnType<typeof mount>|null>(null)
  const {cells,row,dates}=makeWeek(movie,reports,date,imported)
  const revision=JSON.stringify([movie.id,movie.version,reports.map(r=>[r.id,r.version])])

  useEffect(()=>{
    if(!host.current)return
    let alive=true
    setReady(false)
    setError('')
    setDirty(Boolean(imported))
    const grid=mount(host.current,cells,row,()=>setDirty(true))
    api.current=grid
    grid.protect().then(()=>{if(alive)setReady(true)}).catch(()=>{if(alive)setError('Could not protect the formulas. Use Manual Entry.')})
    return ()=>{alive=false;grid.dispose();api.current=null}
  },[revision,date,imported])

  useEffect(()=>{
    if(!dirty)return
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[dirty])
  const canReplace=()=>!dirty||window.confirm('Discard unsaved ticket counts?')
  async function review(){
    if(!ready||!api.current)return
    try{
      const values=await api.current.read()
      onReview({...current,date,...values})
    }catch(e){setError(String(e))}
  }
  return <section className="sheet">
    <h2>{movie.title} · Excel</h2>
    <label>Reporting date<input type="date" min={movie.start_date} max={movie.end_date??undefined} value={date} onChange={e=>{
      if(e.target.value&&e.target.validity.valid&&canReplace()){setDate(e.target.value);setImported(undefined)}
    }}/></label>
    <p>{dates[0]} – {dates[6]} · {dirty?'Unsaved changes':current?'Saved record':'New record'}</p>
    <p>Edit the green cells C{row}–C{row+2} for this date. Review passes and admissions before saving.</p>
    <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBlock:10}}>
      <button disabled={!ready} onClick={()=>api.current?.undo()}>Undo</button>
      <button disabled={!ready} onClick={()=>api.current?.redo()}>Redo</button>
      <button disabled={!ready} onClick={review}>Review day</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    <div ref={host} style={{height:'max(420px,60vh)',position:'relative',overflow:'hidden',pointerEvents:ready?'auto':'none'}}/>
  </section>
}
