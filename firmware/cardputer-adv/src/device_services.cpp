#include "device_services.h"

#include <string.h>

KeyAction decodeKeyAction(const KeyFlags& f) {
  // Esc / Stop is handled by the caller before this map.
  if (f.fn && f.up) return KeyAction::ScrollTop;
  if (f.fn && f.down) return KeyAction::ScrollBottom;
  if (f.fn && (f.backspace || f.del)) return KeyAction::ClearInput;
  if (f.ctrl && (f.backspace || f.del)) return KeyAction::DeleteWord;
  if (f.fn && f.left) return KeyAction::ScrollUp;
  if (f.fn && f.right) return KeyAction::ScrollDown;
  return KeyAction::None;
}

const char* keyActionName(KeyAction a) {
  switch (a) {
    case KeyAction::ScrollUp:
      return "scroll_up";
    case KeyAction::ScrollDown:
      return "scroll_down";
    case KeyAction::ScrollTop:
      return "scroll_top";
    case KeyAction::ScrollBottom:
      return "scroll_bottom";
    case KeyAction::ClearInput:
      return "clear_input";
    case KeyAction::DeleteWord:
      return "delete_word";
    case KeyAction::Help:
      return "help";
    default:
      return "none";
  }
}
