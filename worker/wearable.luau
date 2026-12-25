-- Inspect only the selected public avatar item, off the data model. No instance
-- is ever parented into the place, executed, published, or returned to the site.
local function vector(v) return {v.X,v.Y,v.Z} end
local function read(container)
    if expected~="Accessory" then
        local field=({Shirt="ShirtTemplate",Pants="PantsTemplate",ShirtGraphic="Graphic",Decal="Texture"})[expected]
        local item=container:FindFirstChildWhichIsA(expected,true)
        if not item or not field then return end
        return {{id=1,parent=-1,kind=expected,props={[field]=item[field]}}}
    end
    local accessory
    for _,obj in container:GetDescendants() do
        if obj:IsA("LuaSourceContainer") or obj:IsA("WrapLayer") then return end
        if obj:IsA("Accessory") or obj:IsA("Hat") then
            if accessory then return end
            accessory=obj
        end
    end
    if not accessory then return end
    local h=accessory:FindFirstChild("Handle")
    if not h or not h:IsA("BasePart") then return end
    local surface=h:FindFirstChildOfClass("SurfaceAppearance")
    local special=h:FindFirstChildOfClass("SpecialMesh")
    local attributes={Name="Handle",Size=vector(h.Size),Color={h.Color.R,h.Color.G,h.Color.B}}
    local result={
        {id=1,parent=-1,kind="Accessory",props={AttachmentPoint={accessory.AttachmentPoint:GetComponents()}}},
        {id=2,parent=1,kind=h.ClassName,props=attributes}
    }
    if special then
        table.insert(result,{id=3,parent=2,kind="SpecialMesh",props={
            MeshId=special.MeshId,TextureId=special.TextureId,Scale=vector(special.Scale),
            Offset=vector(special.Offset),VertexColor=vector(special.VertexColor)
        }})
    elseif h:IsA("MeshPart") then
        attributes.MeshId=h.MeshId
        attributes.TextureID=h.TextureID
        attributes.MeshSize=vector(h.MeshSize)
    else return end
    if surface then
        table.insert(result,{id=4,parent=2,kind="SurfaceAppearance",props={ColorMap=surface.ColorMap}})
    end
    for _,a in h:GetChildren() do
        if a:IsA("Attachment") and #result<12 then
            table.insert(result,{id=#result+5,parent=2,kind="Attachment",props={
                Name=a.Name,CFrame={a.CFrame:GetComponents()}
            }})
        end
    end
    return result
end
local allowed,container=pcall(function()
    return game:GetService("InsertService"):LoadAsset(itemId)
end)
if not allowed or not container then return {done=true,issue="denied"} end
local ok,nodes=pcall(read,container)
container:Destroy()
if not ok or not nodes then return {done=true,issue="incompatible"} end
return {done=true,nodes=nodes}
