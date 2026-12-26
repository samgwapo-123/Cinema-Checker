import assert from 'node:assert/strict'
import test from 'node:test'
import {makeWeek,readCounts} from '../src/workbook.ts'

const movie={id:'one',price:299,sr_discount:20,pwd_discount:20,start_date:'2026-12-25'}
const record={...movie,assignment_id:movie.id,date:movie.start_date,r:390,sr:37,pwd:14,specials:[],verified:true,admissions:441}

test('Workbook starts empty and isolates movie, voids and date blocks',()=>{
  const {cells,row}=makeWeek(movie,[{...record,voided:true},{...record,assignment_id:'two'}],'2026-12-26')
  assert.equal(row,13)
  assert.equal(cells.C5.value,undefined)
  assert.equal(cells.C13.style,'input')
  assert.equal(cells.C13.value,undefined)
  assert.equal(cells.D5.formula,'C1*C5')
  assert.equal(cells.E11.formula,'D11/1.1*0.1')
  assert.equal(cells.C64.formula,'SUM(C5,C13,C21,C29,C37,C45,C53)')
})
test('Weekly view carries forward verified totals and keeps historical prices',()=>{
  const {cells}=makeWeek({...movie,price:300},[record],record.date)
  assert.equal(cells.D5.formula,'299*C5')
  assert.equal(cells.D13.formula,'C1*C13')
  const next=makeWeek(movie,[record],'2027-01-01')
  assert.equal(next.cells.H11.formula,'128809.2+D11')
  assert.equal(next.cells.J11.formula,'441+C11')
})
test('Counts require three explicit non-negative whole numbers',()=>{
  assert.deepEqual(readCounts([0,1,2]),{r:0,sr:1,pwd:2})
  for(const n of [null,undefined,-1,0.25,'123',NaN])assert.throws(()=>readCounts([0,0,n]))
})
