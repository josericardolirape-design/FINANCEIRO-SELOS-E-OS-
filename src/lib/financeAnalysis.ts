import type { ComplementItem } from '../types';
export function calculateFinancials(base: number, adjustments: ComplementItem[], cap: number, paid: number) {
 const additions=adjustments.filter(c=>c.incluir&&c.tipo!=='supressao').reduce((sum,c)=>sum+Math.abs(c.valorTotal),0);
 const suppressions=adjustments.filter(c=>c.incluir&&c.tipo==='supressao').reduce((sum,c)=>sum+Math.abs(c.valorTotal),0);
 const forecast=Number((base+additions-suppressions).toFixed(2));
 return {additions:Number(additions.toFixed(2)),suppressions:Number(suppressions.toFixed(2)),forecast,overrun:Number(Math.max(0,forecast-cap).toFixed(2)),remaining:Number((forecast-paid).toFixed(2)),deviation:paid>0?Number((paid-forecast).toFixed(2)):null,k:paid>0&&forecast>0?paid/forecast:null};
}
export function weightedPaidK(rows:Array<{forecast:number;paid:number}>) {
 const paidRows=rows.filter(r=>r.paid>0&&r.forecast>0);
 const forecast=paidRows.reduce((sum,r)=>sum+r.forecast,0);
 return forecast>0?paidRows.reduce((sum,r)=>sum+r.paid,0)/forecast:null;
}
export function documentDifference(pdf:number,excel:number) {return Number((pdf-excel).toFixed(2));}
