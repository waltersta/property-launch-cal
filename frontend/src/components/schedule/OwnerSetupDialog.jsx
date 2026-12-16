import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import OwnerDetailsForm from '@/components/schedule/OwnerDetailsForm'

// First-time setup for the owner of a new copy of the app.
export default function OwnerSetupDialog({ open, onOpenChange, onSaved }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-none border-zinc-300 sm:max-w-md" data-testid="owner-setup-dialog">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-light tracking-tight">Set up your app</DialogTitle>
          <DialogDescription className="font-body text-left">
            Your name and email show in the banner at the top of every listing. You can add your own banner image later in Settings.
          </DialogDescription>
        </DialogHeader>
        <OwnerDetailsForm idPrefix="setup" saveLabel="Save and start" onSaved={onSaved} />
      </DialogContent>
    </Dialog>
  )
}
