-- Gmail API accounts get their own provider so they show the Gmail logo
-- instead of being filed under Google Cloud.
alter type public.account_provider add value if not exists 'gmail';
