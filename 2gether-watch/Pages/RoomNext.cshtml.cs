using _2gether_watch.Rooms;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace _2gether_watch.Pages;

/// <summary>Hosts the rebuilt Svelte room app (ClientApp) while it is in preview.</summary>
public class RoomNextModel : PageModel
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
