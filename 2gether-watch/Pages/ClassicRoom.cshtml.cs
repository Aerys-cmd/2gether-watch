using _2gether_watch.Rooms;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace _2gether_watch.Pages;

/// <summary>The previous Alpine.js room, kept for a while as a fallback at /classic/room/{id}.</summary>
public class ClassicRoomModel : PageModel
{
    public string RoomId { get; set; } = string.Empty;

    public IActionResult OnGet(string? id)
    {
        if (string.IsNullOrWhiteSpace(id) || !RoomValidation.RoomIdPattern().IsMatch(id))
            return RedirectToPage("/Index");

        RoomId = id;
        return Page();
    }
}
