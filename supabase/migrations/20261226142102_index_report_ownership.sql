create index daily_by_owner_assignment on public.daily_reports(user_id, assignment_id, date);
create index audit_by_owner_report on public.audit_logs(user_id, report_id, version);
create index image_by_owner_report on public.printout_images(user_id, report_id);
