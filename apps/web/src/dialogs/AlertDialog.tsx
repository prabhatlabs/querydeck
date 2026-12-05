// Informational alert body — rendered inside an AlertDialog root by DialogHost.
// The single OK action closes the root (controlled open → onOpenChange(false)).
import {
  AlertDialogAction,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@querydeck/ui/components/ui/alert-dialog";
import type { DialogPayloadMap } from "./types";

export function AlertInfo({ payload }: { payload: DialogPayloadMap["alert"] }) {
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>{payload.title}</AlertDialogTitle>
        {payload.description && <AlertDialogDescription>{payload.description}</AlertDialogDescription>}
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogAction>{payload.okLabel ?? "OK"}</AlertDialogAction>
      </AlertDialogFooter>
    </>
  );
}
