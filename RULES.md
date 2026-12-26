# Workbook findings and implementation plan

Six tabs share the TOP GROSS template. In Perfect Marriage, C1 = 299, C2 = C1 × 0.8. C5:C7 are 390, 37 and 14. C11 adds those three. D11 adds their gross sales. Tax divides gross by 1.1 then multiplies by 0.1. Net subtracts unrounded tax. Keep full precision through accumulation and display two decimals. Never seed new assignments from these values.

The checker confirmed ADM is the admission price, #SCREENS counts that day's showings and TA counts tickets since day one. Pass pricing depends on the printout. Explicitly confirm each unit price, whether sales are already counted and the day's total admissions with passes. A single prefilled multiplier in D26 cannot establish a general price. No automatic advance or fee adjustments. Review any mismatch against the official amount. Reports use calculated gross.

1. Set up strict React, private Supabase storage, ownership policies and transactional records.
2. Connect assignments, verified entry, corrections and closing text to one ledger.
3. Stage workbook edits and imports through verification. Add local scan review, pending actual printout samples.
4. Check builds, financial examples, isolation, browser flows and installability.
