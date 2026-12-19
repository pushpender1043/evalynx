import { AppShell } from '../components/layout/AppShell';
import { QuestionBankView } from '../features/questionBank';

export function QuestionBankPage() {
  return (
    <AppShell>
      <QuestionBankView />
    </AppShell>
  );
}
