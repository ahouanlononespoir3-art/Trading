export type PaperPerformanceMetrics={trades:number;expectancyR:number;profitFactor:number;maxDrawdownR:number;netR:number};
export type PaperPromotionInput={paper:PaperPerformanceMetrics;stress:PaperPerformanceMetrics;observedDays:number;dataQualityPass:boolean};
export type PaperPromotionDecision={mature:boolean;performancePass:boolean;executionModelPass:boolean;promote:boolean;suspend:boolean;blockers:string[]};
export function evaluatePaperPromotion(input:PaperPromotionInput):PaperPromotionDecision{
 const {paper,stress,observedDays,dataQualityPass}=input;
 const mature=paper.trades>=30&&observedDays>=14;
 const performancePass=paper.expectancyR>.03&&paper.profitFactor>=1.15&&paper.maxDrawdownR<=8&&dataQualityPass;
 const executionModelPass=mature&&dataQualityPass&&stress.trades>=30&&stress.expectancyR>0&&stress.profitFactor>=1.05&&stress.maxDrawdownR<=8&&stress.netR>0;
 const blockers:string[]=[];
 if(paper.trades<30)blockers.push("30 trades prospectifs minimum");
 if(observedDays<14)blockers.push("14 jours complets de paper trading minimum");
 if(!performancePass&&mature)blockers.push("performance paper trading insuffisante");
 if(!dataQualityPass)blockers.push("qualité de données paper trading insuffisante");
 if(!executionModelPass)blockers.push("stress de coûts virtuels adverse à 0,20R insuffisant");
 return {mature,performancePass,executionModelPass,promote:mature&&performancePass&&executionModelPass,suspend:mature&&(!performancePass||!executionModelPass),blockers};
}
